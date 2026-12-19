import { redis } from './redis';

/** N-5: at most 5 code emails per address per 15 min, whatever sends them: the three request routes
 *  (as a rateLimitMiddleware, auth.routes.ts) and the renewal after a wrong code (takeOtpEmailSlot). */
export const OTP_EMAIL_CAP = { keyPrefix: 'rl:otp-email', windowSeconds: 900, maxRequests: 5 } as const;

/** Counts one code email for this address. False when the cap is used up. Fail-open on Redis error. */
export async function takeOtpEmailSlot(email: string): Promise<boolean> {
  const key = `${OTP_EMAIL_CAP.keyPrefix}:${email.toLowerCase()}`;
  try {
    const count = await redis.incr(key);
    await redis.expire(key, OTP_EMAIL_CAP.windowSeconds, 'NX');
    return count <= OTP_EMAIL_CAP.maxRequests;
  } catch {
    return true;
  }
}
