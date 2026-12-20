import { Request, Response, NextFunction } from 'express';
import { INotificationRepository } from '../../repositories/interfaces/notification.repository';
import { logger } from '../../lib/logger';

/** F90: tells each collaborator who inherited a trip (contracts §9.5). Non-fatal. */
export function makeNotifyOwnershipTransferred(notificationRepo?: INotificationRepository) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    for (const t of req.accountDeletion?.transferred ?? []) {
      try {
        await notificationRepo?.add({
          userId: t.newOwnerId,
          type:  'ownership_transferred',
          title: 'Ahora eres dueño de un viaje',
          body:  `«${t.title}» pasó a tu cuenta porque su dueño eliminó su cuenta.`,
          url:   `/my-trips?tab=trips&focus=${encodeURIComponent(t.tripId)}`,
        });
      } catch (err) {
        logger.warn({ msg: 'notification insert failed', flowId: req.flowId, error: (err as Error).message });
      }
    }
    next();
  };
}
