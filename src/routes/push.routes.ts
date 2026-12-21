import { Router } from 'express';
import { IPushDeviceRepository } from '../repositories/interfaces/push-device.repository';
import { requireAuth } from '../middleware/auth/require-auth.middleware';
import { rateLimitMiddleware } from '../middleware/rate-limit.middleware';
import { validateBody } from '../middleware/validate-body.middleware';
import { registerDeviceSchema, removeDeviceSchema } from '../schemas/push.schemas';
import { makeRegisterDevice, makeRemoveDevice } from '../middleware/push/devices.middleware';
import { respond } from '../middleware/respond.middleware';

/** F28: FCM device registry (contracts §21.2, §21.3). */
export function createPushRouter(devices: IPushDeviceRepository): Router {
  const router = Router();
  const limit = rateLimitMiddleware({ keyPrefix: 'rl:push-devices', windowSeconds: 900, maxRequests: 20, getKey: req => req.user!.userId });

  router.post('/devices', requireAuth, limit, validateBody(registerDeviceSchema), makeRegisterDevice(devices), respond(204));
  router.delete('/devices', requireAuth, limit, validateBody(removeDeviceSchema), makeRemoveDevice(devices), respond(204));

  return router;
}
