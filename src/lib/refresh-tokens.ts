import { redis } from './redis';
import { generateRefreshToken, hashToken } from './tokens';
import type { SessionKind } from './client-kind';

export const REFRESH_TTL = 86400; // 1 day in seconds (web, cookie)
export const REFRESH_TTL_APP = 2592000; // 30 days in seconds (app, body token, F28)

const ttlFor = (kind: SessionKind): number => (kind === 'app' ? REFRESH_TTL_APP : REFRESH_TTL);

// Window during which a just-rotated token still resolves to its replacement
// instead of failing. Multiple tabs share one refresh cookie; if two of them
// call /auth/refresh at nearly the same moment, whichever the server sees
// second would otherwise find its token already deleted and get logged out
// (see validateAndRotate below).
const ROTATION_GRACE_TTL = 10; // seconds

// Stored value: `<userId>|<sessionVersion>|<kind>`. Legacy two-part values read as 'web'.
export async function issueRefreshToken(userId: string, kind: SessionKind = 'web'): Promise<string> {
  const raw     = generateRefreshToken();
  const hash    = hashToken(raw);
  const version = await getSessionVersion(userId);
  await redis.set(`refresh:${hash}`, `${userId}|${version}|${kind}`, 'EX', ttlFor(kind));
  return raw;
}

export async function validateAndRotate(
  rawToken: string,
): Promise<{ userId: string; newRaw: string; kind: SessionKind } | null> {
  const hash  = hashToken(rawToken);
  const value = await redis.get(`refresh:${hash}`);

  if (!value) {
    // Not an active token — it may have just been rotated by a concurrent
    // request on this same cookie (e.g. a second open tab). Hand back the
    // same freshly-issued token rather than rejecting, so this request
    // doesn't clear a cookie the browser may already hold the new value for.
    return resolveRecentlyRotated(hash);
  }

  const [userId, storedVersion, storedKind] = value.split('|');
  const kind: SessionKind = storedKind === 'app' ? 'app' : 'web';
  const currentVersion = await getSessionVersion(userId);
  if (storedVersion !== currentVersion) return null; // password was changed

  // Two requests can both get here with the same token (app resume + timer, two tabs): the GET
  // above isn't a lock. Each writes its own new key first, then claims the rotation with SET NX.
  // The loser drops its key and hands back the winner's token, so the session never forks into
  // two live tokens. The winner's key exists before its claim, so the loser always resolves it.
  const newRaw  = generateRefreshToken();
  const newHash = hashToken(newRaw);
  await redis.set(`refresh:${newHash}`, `${userId}|${currentVersion}|${kind}`, 'EX', ttlFor(kind));
  const claimed = await redis.set(`rotated:${hash}`, newRaw, 'EX', ROTATION_GRACE_TTL, 'NX');
  if (!claimed) {
    await redis.del(`refresh:${newHash}`);
    return resolveRecentlyRotated(hash);
  }
  await redis.del(`refresh:${hash}`);
  return { userId, newRaw, kind };
}

async function resolveRecentlyRotated(oldHash: string): Promise<{ userId: string; newRaw: string; kind: SessionKind } | null> {
  const newRaw = await redis.get(`rotated:${oldHash}`);
  if (!newRaw) return null;
  const newValue = await redis.get(`refresh:${hashToken(newRaw)}`);
  if (!newValue) return null; // superseded token was since revoked/logged out
  const [userId, , storedKind] = newValue.split('|');
  return { userId, newRaw, kind: storedKind === 'app' ? 'app' : 'web' };
}

export async function revokeRefreshToken(rawToken: string): Promise<void> {
  await redis.del(`refresh:${hashToken(rawToken)}`);
}

export async function invalidateUserSessions(userId: string): Promise<void> {
  await redis.incr(`session_version:${userId}`);
}

async function getSessionVersion(userId: string): Promise<string> {
  return (await redis.get(`session_version:${userId}`)) ?? '0';
}
