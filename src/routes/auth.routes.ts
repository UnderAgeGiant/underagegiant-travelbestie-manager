import { Router } from 'express';
import { UserController } from '../controllers/user.controller';
import { IHighlightRepository } from '../repositories/interfaces/highlight.repository.interface';
import { makeMigrateAnonymousHighlights } from '../middleware/highlights/migrate-anonymous-highlights.middleware';
import { decryptPayloadMiddleware } from '../middleware/auth/decrypt-payload.middleware';
import { validateBody } from '../middleware/validate-body.middleware';
import {
  requestOtpSchema, registerSchema, loginSchema, requestProfileOtpSchema,
  requestPasswordResetSchema, resetPasswordSchema, profileSchema, requestDeleteOtpSchema, deleteAccountSchema,
} from '../schemas/auth.schemas';
import { checkEmailAvailable } from '../middleware/auth/check-email-available.middleware';
import { hashPasswordMiddleware } from '../middleware/auth/hash-password.middleware';
import { verifyPasswordMiddleware } from '../middleware/auth/verify-password.middleware';
import { signTokenMiddleware } from '../middleware/auth/sign-token.middleware';
import { sendWelcomeEmailMiddleware } from '../middleware/auth/send-welcome-email.middleware';
import { respond } from '../middleware/respond.middleware';
import { rateLimitMiddleware }   from '../middleware/rate-limit.middleware';
import { OTP_EMAIL_CAP }         from '../lib/otp-email-cap';
import { generateOtpMiddleware } from '../middleware/auth/generate-otp.middleware';
import { verifyOtpMiddleware }   from '../middleware/auth/verify-otp.middleware';
import { requireAuth }                     from '../middleware/auth/require-auth.middleware';
import { verifyCurrentPasswordMiddleware } from '../middleware/auth/verify-current-password.middleware';
import { hashNewPasswordMiddleware }       from '../middleware/auth/hash-new-password.middleware';
import { checkNewEmailTaken }              from '../middleware/auth/check-new-email-taken.middleware';
import { generateProfileOtpMiddleware }    from '../middleware/auth/generate-profile-otp.middleware';
import { verifyProfileOtpMiddleware }      from '../middleware/auth/verify-profile-otp.middleware';
import { generateResetOtpMiddleware }      from '../middleware/auth/generate-reset-otp.middleware';
import { verifyResetOtpMiddleware }        from '../middleware/auth/verify-reset-otp.middleware';
import { verifyTurnstile }                 from '../middleware/auth/verify-turnstile.middleware';
import { logCtaEvent }                     from '../lib/log-event';
import { aliasAnonymousUser }              from '../middleware/auth/alias-anonymous-user.middleware';
import { validateRefreshTokenMiddleware }  from '../middleware/auth/validate-refresh-token.middleware';
import { signRefreshedTokenMiddleware }    from '../middleware/auth/sign-refreshed-token.middleware';
import { revokeRefreshTokenMiddleware }    from '../middleware/auth/revoke-refresh-token.middleware';
import { invalidateSessionsMiddleware }    from '../middleware/auth/invalidate-sessions.middleware';
import { validateUsername }                from '../middleware/auth/validate-username.middleware';
import { rejectTakenUsername }             from '../middleware/auth/reject-taken-username.middleware';
import { IReferralRepository }             from '../repositories/interfaces/referral.repository';
import { makeAttachReferral }              from '../middleware/referrals/attach-referral.middleware';
import { makeRecordAnonymousId }           from '../middleware/referrals/record-anonymous-id.middleware';
import { IAccountRepository }              from '../repositories/interfaces/account.repository';
import { INotificationRepository }         from '../repositories/interfaces/notification.repository';
import { requireCurrentPassword }          from '../middleware/auth/require-current-password.middleware';
import { generateDeleteOtpMiddleware }     from '../middleware/auth/generate-delete-otp.middleware';
import { verifyDeleteOtpMiddleware }       from '../middleware/auth/verify-delete-otp.middleware';
import { makeDeleteAccount, invalidateDeletedUserSessions } from '../middleware/auth/delete-account.middleware';
import { makeNotifyOwnershipTransferred }  from '../middleware/notifications/notify-ownership-transferred.middleware';
import { deletePosthogPerson }             from '../lib/posthog-person';
import { makeDetectReturningUser }         from '../middleware/auth/detect-returning-user.middleware';
import { evictDeletedAccountCaches }       from '../middleware/auth/evict-deleted-account-caches.middleware';

// referralRepo (F81) is optional so older test call sites keep working; without it nothing is attributed or recorded.
// accountRepo (F90) likewise: without it the two deletion routes are not mounted.
export function createAuthRouter(
  user: UserController, highlightRepo: IHighlightRepository, referralRepo?: IReferralRepository,
  accountRepo?: IAccountRepository, notificationRepo?: INotificationRepository,
): Router {
  const router = Router();
  const migrateAnonymousHighlights = makeMigrateAnonymousHighlights(highlightRepo);
  const recordAnonymousId = makeRecordAnonymousId(referralRepo);

  // N-5: 5 code emails per address per 15 min, shared by the three request routes and the
  // wrong-code renewals in the verify middlewares (key rl:otp-email:<address>).
  const otpEmailLimit = rateLimitMiddleware({
    ...OTP_EMAIL_CAP,
    getKey: req => String(req.body.email ?? req.body.newEmail).toLowerCase(),
  });

  router.post('/request-otp',
    rateLimitMiddleware({ keyPrefix: 'rl:req-otp', windowSeconds: 900, maxRequests: 5 }),
    validateBody(requestOtpSchema),
    verifyTurnstile,
    user.findByEmail,
    checkEmailAvailable,
    otpEmailLimit,                      // after the "already registered" 400, so those don't use up the cap
    generateOtpMiddleware,
    logCtaEvent('cta_otp_requested'),
    respond(200)
  );

  router.post('/register',
    rateLimitMiddleware({ keyPrefix: 'rl:register', windowSeconds: 900, maxRequests: 10 }),
    decryptPayloadMiddleware,
    validateBody(registerSchema),
    user.findByEmail,
    checkEmailAvailable,
    makeDetectReturningUser(accountRepo),
    verifyOtpMiddleware,
    hashPasswordMiddleware,
    user.create,
    sendWelcomeEmailMiddleware,
    signTokenMiddleware,
    (req, _res, next) => { if (req.returningUser) req.result = { ...(req.result as object), returningUser: true }; next(); },
    makeAttachReferral(referralRepo),   // before recordAnonymousId: the new user's own id is not the referrer's
    recordAnonymousId,
    migrateAnonymousHighlights,
    aliasAnonymousUser,
    logCtaEvent('cta_register', req => ({ email: req.foundUser?.email })),
    (req, res, next) => req.referralAttribution
      ? logCtaEvent('cta_referral_attributed', r => ({ ...r.referralAttribution }))(req, res, next)
      : next(),
    respond(201)
  );

  router.post('/login',
    decryptPayloadMiddleware,
    validateBody(loginSchema),
    rateLimitMiddleware({
      keyPrefix: 'rl:login',
      windowSeconds: 900,
      maxRequests: 10,
      getKey: req => `${req.ip ?? 'unknown'}:${String(req.body.email ?? '').toLowerCase()}`,
    }),
    verifyTurnstile,
    user.findByEmail,
    verifyPasswordMiddleware,
    signTokenMiddleware,
    recordAnonymousId,
    migrateAnonymousHighlights,
    aliasAnonymousUser,
    logCtaEvent('cta_login', req => ({ email: req.foundUser?.email })),
    respond(200)
  );

  router.post('/refresh',
    validateRefreshTokenMiddleware,
    user.findByRefreshUser,
    signRefreshedTokenMiddleware,
    recordAnonymousId,
    logCtaEvent('user_active'),   // once per visit / silent refresh → DAU/MAU in PostHog
    respond(200),
  );

  router.post('/logout',
    requireAuth,
    revokeRefreshTokenMiddleware,
    respond(204),
  );

  router.post('/request-profile-otp',
    requireAuth,
    rateLimitMiddleware({ keyPrefix: 'rl:profile-otp', windowSeconds: 900, maxRequests: 5 }),
    validateBody(requestProfileOtpSchema),
    user.findByNewEmail,
    checkNewEmailTaken,
    otpEmailLimit,
    generateProfileOtpMiddleware,
    respond(200),
  );

  router.post('/request-password-reset',
    rateLimitMiddleware({ keyPrefix: 'rl:reset-otp', windowSeconds: 900, maxRequests: 5 }),
    validateBody(requestPasswordResetSchema),
    otpEmailLimit,                      // before the lookup: known and unknown addresses get the same 429
    user.findByEmail,
    generateResetOtpMiddleware,
    respond(200),
  );

  router.post('/reset-password',
    decryptPayloadMiddleware,
    validateBody(resetPasswordSchema),
    user.findByEmail,
    verifyResetOtpMiddleware,
    hashNewPasswordMiddleware,
    user.resetPassword,
    invalidateSessionsMiddleware,
    logCtaEvent('cta_password_reset', req => ({ email: req.body.email })),
    respond(200),
  );

  router.put('/profile',
    requireAuth,
    decryptPayloadMiddleware,
    validateBody(profileSchema),
    validateUsername,
    user.findById,
    verifyCurrentPasswordMiddleware,
    hashNewPasswordMiddleware,
    user.findByNewEmail,
    checkNewEmailTaken,
    verifyProfileOtpMiddleware,
    user.findByRequestedUsername,
    rejectTakenUsername,
    user.update,
    invalidateSessionsMiddleware,
    respond(200),
  );

  if (accountRepo) {
    // F90: the account's own address, read after requireCurrentPassword so a wrong password never uses the cap.
    const accountEmailLimit = rateLimitMiddleware({ ...OTP_EMAIL_CAP, getKey: req => req.foundUser!.email.toLowerCase() });

    router.post('/request-delete-otp',
      requireAuth,
      rateLimitMiddleware({ keyPrefix: 'rl:delete-otp', windowSeconds: 900, maxRequests: 5, getKey: req => req.user!.userId }),
      decryptPayloadMiddleware,
      validateBody(requestDeleteOtpSchema),
      user.findById,
      requireCurrentPassword,
      accountEmailLimit,
      generateDeleteOtpMiddleware,
      respond(200),
    );

    router.post('/delete-account',
      requireAuth,
      rateLimitMiddleware({ keyPrefix: 'rl:delete-account', windowSeconds: 900, maxRequests: 10, getKey: req => req.user!.userId }),
      decryptPayloadMiddleware,
      validateBody(deleteAccountSchema),
      user.findById,
      requireCurrentPassword,
      verifyDeleteOtpMiddleware,
      makeDeleteAccount(accountRepo),
      invalidateDeletedUserSessions,
      evictDeletedAccountCaches,
      revokeRefreshTokenMiddleware,
      makeNotifyOwnershipTransferred(notificationRepo),
      logCtaEvent('cta_account_deleted', req => ({
        tripsTransferred: req.accountDeletion!.transferred.length,
        tripsDeleted: req.accountDeletion!.tripsDeleted,
      })),
      (req, _res, next) => { deletePosthogPerson(req.foundUser!.id); next(); },
      respond(204),
    );
  }

  return router;
}
