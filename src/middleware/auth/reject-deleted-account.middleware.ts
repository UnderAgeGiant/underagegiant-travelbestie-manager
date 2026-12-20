import { Request, Response, NextFunction, RequestHandler } from 'express';
import { IUserRepository } from '../../repositories/interfaces/user.repository';
import { respondError } from '../../lib/respond-error';

/** F90: a still-valid JWT whose account was deleted → 401 account_deleted, so the client logs out.
 *  Placed first on the trip-save chains, which would otherwise answer a misleading 404 / 402. */
export function makeRejectDeletedAccount(users: IUserRepository): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!(await users.findById(req.user!.userId))) { respondError(req, res, 401, { error: 'account_deleted' }); return; }
      next();
    } catch (err) { next(err); }
  };
}
