import { issueRefreshToken, validateAndRotate, revokeRefreshToken, invalidateUserSessions } from '../../src/lib/refresh-tokens';
import { hashToken } from '../../src/lib/tokens';

jest.mock('../../src/lib/redis', () => ({
  redis: {
    set:  jest.fn().mockResolvedValue('OK'),
    get:  jest.fn(),
    del:  jest.fn().mockResolvedValue(1),
    incr: jest.fn().mockResolvedValue(1),
  },
}));

const r = (jest.requireMock('../../src/lib/redis') as {
  redis: { set: jest.Mock; get: jest.Mock; del: jest.Mock; incr: jest.Mock };
}).redis;

const USER_ID = 'user-uuid-1';

beforeEach(() => jest.clearAllMocks());

describe('issueRefreshToken', () => {
  it('stores a hashed key in Redis with 86400 TTL and returns raw token', async () => {
    r.get.mockResolvedValue(null);  // session_version → '0' (null → default '0')
    const raw = await issueRefreshToken(USER_ID);
    expect(raw).toMatch(/^[0-9a-f]{64}$/);
    expect(r.set).toHaveBeenCalledWith(
      expect.stringMatching(/^refresh:[0-9a-f]{64}$/),
      `${USER_ID}|0|web`,
      'EX',
      86400,
    );
  });
});

describe('validateAndRotate', () => {
  it('returns null when token not found', async () => {
    r.get.mockResolvedValue(null);
    expect(await validateAndRotate('nonexistent')).toBeNull();
  });

  it('returns null when session version has been incremented (password changed)', async () => {
    r.get
      .mockResolvedValueOnce(`${USER_ID}|2`)  // token key: stored version 2
      .mockResolvedValueOnce('3');             // session_version key: current version 3
    expect(await validateAndRotate('some-token')).toBeNull();
  });

  it('deletes old key, writes new key, returns userId + new raw token', async () => {
    r.get
      .mockResolvedValueOnce(`${USER_ID}|0`)  // token key
      .mockResolvedValueOnce(null);            // session_version key → '0'
    const result = await validateAndRotate('valid-token');
    expect(result).not.toBeNull();
    expect(result!.userId).toBe(USER_ID);
    expect(result!.newRaw).toMatch(/^[0-9a-f]{64}$/);
    expect(r.del).toHaveBeenCalledTimes(1);
    expect(r.set).toHaveBeenCalledWith(
      expect.stringMatching(/^refresh:[0-9a-f]{64}$/),
      `${USER_ID}|0|web`,
      'EX',
      86400,
    );
  });

  it('also stores a short-lived rotation pointer from the old token to the new one', async () => {
    r.get
      .mockResolvedValueOnce(`${USER_ID}|0`)  // token key
      .mockResolvedValueOnce(null);            // session_version key → '0'
    const result = await validateAndRotate('valid-token');
    const oldHash = hashToken('valid-token');
    expect(r.set).toHaveBeenCalledWith(`rotated:${oldHash}`, result!.newRaw, 'EX', 10, 'NX');
  });

  it('resolves a concurrent request racing a just-rotated token to the same new token (multi-tab race)', async () => {
    const oldHash = hashToken('raced-old-token');
    const newRaw  = 'a'.repeat(64);
    r.get
      .mockResolvedValueOnce(null)                  // token key: already rotated away
      .mockResolvedValueOnce(newRaw)                 // rotated:{oldHash} → newRaw
      .mockResolvedValueOnce(`${USER_ID}|0`);        // refresh:{hash(newRaw)} still active
    const result = await validateAndRotate('raced-old-token');
    expect(result).toEqual({ userId: USER_ID, newRaw, kind: 'web' });
    expect(r.get).toHaveBeenNthCalledWith(2, `rotated:${oldHash}`);
    expect(r.get).toHaveBeenNthCalledWith(3, `refresh:${hashToken(newRaw)}`);
  });

  it('rejects a raced token whose rotated replacement was since revoked', async () => {
    const newRaw = 'b'.repeat(64);
    r.get
      .mockResolvedValueOnce(null)     // token key: already rotated away
      .mockResolvedValueOnce(newRaw)    // rotated:{oldHash} → newRaw
      .mockResolvedValueOnce(null);     // refresh:{hash(newRaw)} gone (revoked/expired)
    expect(await validateAndRotate('raced-old-token')).toBeNull();
  });

  it('rejects a token that is simply invalid (no rotation pointer either)', async () => {
    r.get
      .mockResolvedValueOnce(null)   // token key: not found
      .mockResolvedValueOnce(null);  // rotated:{hash}: not found either
    expect(await validateAndRotate('never-issued')).toBeNull();
  });
});

describe('app sessions (F28)', () => {
  it('issues an app token with a 30-day TTL', async () => {
    r.get.mockResolvedValue(null);
    await issueRefreshToken(USER_ID, 'app');
    expect(r.set).toHaveBeenCalledWith(expect.stringMatching(/^refresh:/), `${USER_ID}|0|app`, 'EX', 2592000);
  });

  it('rotating an app token keeps kind app and the 30-day TTL', async () => {
    r.get.mockResolvedValueOnce(`${USER_ID}|0|app`).mockResolvedValueOnce(null);
    const result = await validateAndRotate('app-token');
    expect(result!.kind).toBe('app');
    expect(r.set).toHaveBeenCalledWith(expect.stringMatching(/^refresh:/), `${USER_ID}|0|app`, 'EX', 2592000);
  });

  it('a legacy two-part value reads as web and rotates with the 1-day TTL', async () => {
    r.get.mockResolvedValueOnce(`${USER_ID}|0`).mockResolvedValueOnce(null);
    const result = await validateAndRotate('legacy-token');
    expect(result!.kind).toBe('web');
    expect(r.set).toHaveBeenCalledWith(expect.stringMatching(/^refresh:/), `${USER_ID}|0|web`, 'EX', 86400);
  });

  it('a raced app token resolves with kind app', async () => {
    const newRaw = 'c'.repeat(64);
    r.get.mockResolvedValueOnce(null).mockResolvedValueOnce(newRaw).mockResolvedValueOnce(`${USER_ID}|0|app`);
    expect(await validateAndRotate('raced-app')).toEqual({ userId: USER_ID, newRaw, kind: 'app' });
  });
});

describe('rotation claim (parallel refresh of one token)', () => {
  it('the loser of the SET NX claim deletes its own new key and returns the winner\'s token', async () => {
    const winnerRaw = 'e'.repeat(64);
    r.get
      .mockResolvedValueOnce(`${USER_ID}|0|app`)    // token key: still there (both read it)
      .mockResolvedValueOnce(null)                    // session_version → '0'
      .mockResolvedValueOnce(winnerRaw)               // rotated:{oldHash} → winner's token
      .mockResolvedValueOnce(`${USER_ID}|0|app`);     // refresh:{hash(winner)} live
    r.set
      .mockResolvedValueOnce('OK')                    // own refresh:{newHash}
      .mockResolvedValueOnce(null);                   // rotated NX: already claimed
    const result = await validateAndRotate('raced-token');
    expect(result).toEqual({ userId: USER_ID, newRaw: winnerRaw, kind: 'app' });
    const ownKey = r.set.mock.calls[0][0] as string;
    expect(r.del).toHaveBeenCalledWith(ownKey);
    expect(r.del).not.toHaveBeenCalledWith(`refresh:${hashToken('raced-token')}`);
  });
});

describe('revokeRefreshToken', () => {
  it('calls DEL on the hashed key', async () => {
    await revokeRefreshToken('some-raw-token');
    expect(r.del).toHaveBeenCalledWith(expect.stringMatching(/^refresh:[0-9a-f]{64}$/));
  });
});

describe('invalidateUserSessions', () => {
  it('increments session_version for the userId', async () => {
    await invalidateUserSessions(USER_ID);
    expect(r.incr).toHaveBeenCalledWith(`session_version:${USER_ID}`);
  });
});
