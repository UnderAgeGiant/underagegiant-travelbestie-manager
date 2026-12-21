import { Request, Response, NextFunction, RequestHandler } from 'express';
import { IPushDeviceRepository } from '../../repositories/interfaces/push-device.repository';

/** §21.2: the token now belongs to the caller, whoever had it before (a shared phone). */
export function makeRegisterDevice(devices: IPushDeviceRepository): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      await devices.upsert(req.body.token, req.user!.userId, req.body.platform);
      next();
    } catch (err) { next(err); }
  };
}

/** §21.3: deletes only the caller's own row; another user's token is left alone (still 204). */
export function makeRemoveDevice(devices: IPushDeviceRepository): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      await devices.remove(req.body.token, req.user!.userId);
      next();
    } catch (err) { next(err); }
  };
}
