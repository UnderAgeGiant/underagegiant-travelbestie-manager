import { StubAccountRepository } from './helpers/stubs';

describe('StubAccountRepository', () => {
  it('remembers a deleted email hmac', async () => {
    const repo = new StubAccountRepository();
    expect(await repo.isDeletedEmail('h')).toBe(false);
    await repo.deleteAccount('u1', 'h');
    expect(await repo.isDeletedEmail('h')).toBe(true);
    expect(repo.calls).toEqual([{ userId: 'u1', emailHmac: 'h' }]);
  });

  it('returns the configured result', async () => {
    const repo = new StubAccountRepository();
    repo.result = { transferred: [{ tripId: 't1', title: 'Roma', newOwnerId: 'u2' }], tripsDeleted: 3, sharedTrips: [] };
    expect(await repo.deleteAccount('u1', 'h')).toEqual(repo.result);
  });
});
