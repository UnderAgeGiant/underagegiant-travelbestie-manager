import { Router, RequestHandler } from 'express';
import { TripController } from '../controllers/trip.controller';
import { KarmaController } from '../controllers/karma.controller';
import { CollaboratorController } from '../controllers/collaborator.controller';
import { ICollaboratorRepository } from '../repositories/interfaces/collaborator.repository';
import { IUserRepository } from '../repositories/interfaces/user.repository';
import { ITripRepository } from '../repositories/interfaces/trip.repository';
import { INotificationRepository } from '../repositories/interfaces/notification.repository';
import { TrophyRecorder } from '../lib/trophy-recorder';
import { makeRecordTrophy } from '../middleware/trophies/record-trophy.middleware';
import { exportTarget, publishTarget } from '../middleware/trophies/trophy-targets';
import { requireAuth } from '../middleware/auth/require-auth.middleware';
import { makeRejectDeletedAccount } from '../middleware/auth/reject-deleted-account.middleware';
import { validateBody } from '../middleware/validate-body.middleware';
import { createTripSchema, updateTripSchema } from '../schemas/trip.schemas';
import { inviteCollaboratorSchema } from '../schemas/collaborator.schemas';
import { checkTripOwnership } from '../middleware/trips/check-trip-ownership.middleware';
import { makeCheckTripEditAccess } from '../middleware/collaborators/check-trip-edit-access.middleware';
import { makeResolveInvitee } from '../middleware/collaborators/resolve-invitee.middleware';
import { makeCheckInviteTarget } from '../middleware/collaborators/check-invite-target.middleware';
import { requireAcceptedInvite } from '../middleware/collaborators/require-accepted-invite.middleware';
import { makeAttachCollaboratorTrips } from '../middleware/collaborators/attach-collaborator-trips.middleware';
import { sendCollaboratorInviteEmailMiddleware } from '../middleware/collaborators/send-collaborator-invite-email.middleware';
import { makeNotifyCollaboratorInvite } from '../middleware/notifications/notify-collaborator-invite.middleware';
import { makeNotifyCollaboratorAccepted } from '../middleware/notifications/notify-collaborator-accepted.middleware';
import { buildTripResponse } from '../middleware/trips/build-trip-response.middleware';
import { loadItineraryContext } from '../middleware/trips/load-itinerary-context.middleware';
import { itineraryExportSchema } from '../schemas/itinerary.schemas';
import { generateItinerary } from '../middleware/trips/generate-itinerary.middleware';
import { prepareOwnedClone } from '../middleware/trips/prepare-owned-clone.middleware';
import { markEstimateStale } from '../middleware/trips/mark-estimate-stale.middleware';
import { makeAttachAiPlanFlow } from '../middleware/trips/attach-ai-plan-flow.middleware';
import { IReferralRepository } from '../repositories/interfaces/referral.repository';
import { makeSettleReferral } from '../middleware/referrals/settle-referral.middleware';
import { IAiPlanRequestRepository } from '../repositories/interfaces/ai-plan-request.repository';
import { returnFreshEstimate } from '../middleware/trips/return-fresh-estimate.middleware';
import { makeComputeEstimate } from '../middleware/trips/compute-estimate.middleware';
import { evictUnsharedCaches } from '../middleware/trips/evict-unshared-caches.middleware';
import { rateLimitMiddleware } from '../middleware/rate-limit.middleware';
import { respond } from '../middleware/respond.middleware';
import { logCtaEvent } from '../lib/log-event';
import { makeClaimFirstPlanIfAvailable } from '../middleware/first-plan/claim-first-plan-if-available.middleware';
import { makeReleaseFirstPlanOnError } from '../middleware/first-plan/release-first-plan-on-error.middleware';
import { unlessFirstPlan, whenFirstPlan } from '../middleware/first-plan/unless-first-plan';
import { TRIP_ESTIMATE_RATE_LIMIT } from '../lib/ai-limits';
import { IPriceEstimateRepository } from '../repositories/interfaces/price-estimate.repository';
import type { PriceRedis } from '../lib/price-fetcher';
import { Request } from 'express';

// Wraps a middleware so it is skipped when the trip has already been exported.
function skipIfExported(fn: RequestHandler): RequestHandler {
  return (req, res, next) => req.trip?.itineraryExportedAt ? next() : fn(req, res, next);
}

// Per-user key (limiters run after requireAuth) — same helper as notifications.routes.ts.
const byUser = (req: Request): string => req.user?.userId ?? req.ip ?? 'unknown';

// Lazy: loading lib/redis at import time would open a connection in every suite that mounts this router.
const lazyRedis: PriceRedis = {
  get: key => (require('../lib/redis') as typeof import('../lib/redis')).redis.get(key),
  set: (key, value, mode, ttl) => (require('../lib/redis') as typeof import('../lib/redis')).redis.set(key, value, mode, ttl),
};

export function createTripsRouter(
  trip: TripController,
  karma: KarmaController,
  collaborator: CollaboratorController,
  collaboratorRepo: ICollaboratorRepository,
  userRepo: IUserRepository,
  tripRepo: ITripRepository,
  notificationRepo: INotificationRepository,
  trophies?: TrophyRecorder,
  // Only the estimate route reads this; older test call sites omit it, and the estimate route then answers 500.
  priceRepo?: IPriceEstimateRepository,
  // F84: tags AI-sourced creations with the plan flow; older test call sites omit it (no flow logged).
  aiPlanRequestRepo?: IAiPlanRequestRepository,
  // F81: pays the referrer when this is the referred user's first plan; older test call sites omit it.
  referralRepo?: IReferralRepository,
): Router {
  const router = Router();

  router.use(requireAuth);
  // F90: a stale JWT of a deleted account → 401 on every trip write (saves, clone, share, delete, collaborators…).
  // Reads skip it: they return nothing for a deleted user anyway. Costs one PK lookup per write.
  const rejectDeletedAccount = makeRejectDeletedAccount(userRepo);
  router.use((req, res, next) => (req.method === 'GET' ? next() : rejectDeletedAccount(req, res, next)));

  const checkTripEditAccess = makeCheckTripEditAccess(collaboratorRepo);
  const checkTripEstimateAccess = makeCheckTripEditAccess(collaboratorRepo, 403);

  router.get('/',
    trip.findByOwner,
    makeAttachCollaboratorTrips(tripRepo, collaboratorRepo),
    markEstimateStale,
    respond(200),
  );

  router.get('/invites',
    collaborator.listPendingForUser,
    respond(200),
  );

  router.post('/',
    validateBody(createTripSchema),
    makeClaimFirstPlanIfAvailable(userRepo),          // F79: the first plan is free
    unlessFirstPlan(karma.requireForTrip),
    trip.create,
    makeReleaseFirstPlanOnError(userRepo),
    unlessFirstPlan(karma.spendForTripCreated),
    makeAttachAiPlanFlow(aiPlanRequestRepo),
    logCtaEvent('cta_trip_create', req => ({
      tripId: req.trip!.id, fromAi: !!req.body.sourceAiPlanRequestId, stopCount: req.body.stops.length,
      ...(req.aiPlanFlow ? { flow: req.aiPlanFlow } : {}),
    })),
    whenFirstPlan(logCtaEvent('cta_first_plan_saved', req => ({ path: req.body.sourceAiPlanRequestId ? 'ai' : 'manual', tripId: req.trip!.id }))),
    whenFirstPlan(makeSettleReferral(referralRepo, notificationRepo)),
    buildTripResponse,
    markEstimateStale,
    respond(201),
  );

  router.post('/:id/itinerary',
    validateBody(itineraryExportSchema),   // before the karma chain: a bad body never costs a Token
    trip.findById,
    checkTripOwnership,
    skipIfExported(karma.requireForTrip),
    skipIfExported(karma.spend),
    skipIfExported(trip.recordExport),
    // generateItinerary ends the response itself (res.end(buffer)), so the header must be set here.
    // Accepted edge: if generation then fails, the trophy is already recorded.
    makeRecordTrophy(trophies, 'excel_export', exportTarget),
    loadItineraryContext,
    generateItinerary,
  );

  router.put('/:id',
    trip.findById,
    checkTripEditAccess,
    validateBody(updateTripSchema),
    trip.update,
    buildTripResponse,
    markEstimateStale,
    respond(200),
  );

  router.post('/:id/estimate',
    rateLimitMiddleware({ keyPrefix: 'rl:trip-estimate', windowSeconds: 3600, maxRequests: TRIP_ESTIMATE_RATE_LIMIT, getKey: byUser }),
    trip.findById,
    checkTripEstimateAccess,
    returnFreshEstimate,
    makeComputeEstimate(priceRepo, lazyRedis),
    trip.saveEstimate,
    logCtaEvent('cta_trip_estimate', req => ({ tripId: req.params.id })),
    respond(200),
  );

  router.delete('/:id',
    trip.findById,
    checkTripOwnership,
    trip.delete,
    logCtaEvent('cta_trip_delete', req => ({ tripId: req.params.id })),
    respond(204),
  );

  router.post('/:id/share',
    trip.findById,
    checkTripOwnership,
    trip.shareIfAlreadyShared,          // already-shared trips short-circuit: only a first publish counts
    trip.createShare,
    makeRecordTrophy(trophies, 'publish_plan', publishTarget),
    logCtaEvent('cta_trip_share', req => ({ tripId: req.params.id })),
    respond(200),
  );

  // Unpublish (§2.6b): owner-only (collaborators/strangers 404), idempotent; a later publish issues a new shareId.
  router.delete('/:id/share',
    trip.findById,
    checkTripOwnership,
    trip.unshare,
    evictUnsharedCaches,
    logCtaEvent('cta_trip_unshare', req => ({ tripId: req.params.id })),
    respond(204),
  );

  router.post('/:id/clone',
    trip.findById,
    checkTripOwnership,
    prepareOwnedClone,
    karma.requireForTrip,
    trip.create,
    karma.spendForTripCreated,
    buildTripResponse,
    logCtaEvent('cta_trip_clone', req => ({ sourceTripId: req.params.id, newTripId: (req.result as { id?: string } | undefined)?.id })),
    respond(201),
  );

  router.post('/:id/collaborators',
    rateLimitMiddleware({ keyPrefix: 'rl:collaborator-invite', windowSeconds: 3600, maxRequests: 10, getKey: byUser }),
    validateBody(inviteCollaboratorSchema),
    trip.findById,
    checkTripOwnership,
    makeResolveInvitee(userRepo),
    makeCheckInviteTarget(collaboratorRepo),
    karma.requireForCollaboratorInvite,
    collaborator.invite,
    karma.spendForCollaboratorInvite,
    makeNotifyCollaboratorInvite(notificationRepo),
    sendCollaboratorInviteEmailMiddleware,
    logCtaEvent('cta_collaborator_invite', req => ({ tripId: req.params.id, invitedEmail: req.invitedUser!.email })),
    respond(201),
  );

  router.post('/:id/collaborators/accept',
    trip.findById,
    collaborator.accept,
    requireAcceptedInvite,
    makeNotifyCollaboratorAccepted(notificationRepo),
    logCtaEvent('cta_collaborator_accept', req => ({ tripId: req.params.id })),
    respond(200),
  );

  router.delete('/:id/collaborators/:userId',
    trip.findById,
    checkTripOwnership,
    collaborator.remove,
    respond(204),
  );

  router.get('/:id/collaborators',
    trip.findById,
    checkTripEditAccess,
    collaborator.listForTrip,
    respond(200),
  );

  return router;
}
