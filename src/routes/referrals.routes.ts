import { Router } from 'express';
import { ReferralController } from '../controllers/referral.controller';
import { requireAuth } from '../middleware/auth/require-auth.middleware';
import { rateLimitMiddleware } from '../middleware/rate-limit.middleware';
import { rejectMalformedCode, requireInviter } from '../middleware/referrals/require-inviter.middleware';
import { respond } from '../middleware/respond.middleware';
import { IUserRepository } from '../repositories/interfaces/user.repository';
import { makeRejectDeletedAccount } from '../middleware/auth/reject-deleted-account.middleware';

/** F81 Referral Tokens (contracts §19.1–19.2). `/me` must stay before `/:code`. Neither response is cached. */
// userRepo (F90) is optional for older test call sites; without it a deleted account's JWT isn't checked here.
export function createReferralsRouter(referral: ReferralController, userRepo?: IUserRepository): Router {
  const router = Router();
  const rejectDeletedAccount = userRepo ? makeRejectDeletedAccount(userRepo) : (_req: unknown, _res: unknown, next: () => void) => next();

  router.get('/me',
    requireAuth,
    rateLimitMiddleware({ keyPrefix: 'rl:ref-me', windowSeconds: 60, maxRequests: 60, getKey: req => req.user!.userId }),
    rejectDeletedAccount,   // F90: getOrCreateCode throws "User not found" (500) for a deleted account
    referral.code,
    referral.summary,
    respond(200),
  );

  // Public: the sign-up line "@ana te invitó". Only username + first name, never ids or email.
  router.get('/:code',
    rateLimitMiddleware({ keyPrefix: 'rl:ref-lookup', windowSeconds: 900, maxRequests: 20 }),
    rejectMalformedCode,
    referral.findInviter,
    requireInviter,
    respond(200),
  );

  return router;
}
