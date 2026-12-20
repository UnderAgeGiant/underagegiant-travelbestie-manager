import { Request, Response, NextFunction } from 'express';
import { IAccountRepository } from '../../repositories/interfaces/account.repository';
import { hashDeletedEmail } from '../../lib/deleted-email';
import { invalidateUserSessions } from '../../lib/refresh-tokens';
import { logger } from '../../lib/logger';

/** F90: the whole deletion is one repository transaction; failure → 500 via next(err). */
export function makeDeleteAccount(accountRepo: IAccountRepository) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      req.accountDeletion = await accountRepo.deleteAccount(req.foundUser!.id, hashDeletedEmail(req.foundUser!.email));
      next();
    } catch (err) { next(err); }
  };
}

/** Logs out every device at its next refresh. Non-fatal: the user row is already gone. */
export async function invalidateDeletedUserSessions(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    await invalidateUserSessions(req.foundUser!.id);
  } catch (err) {
    logger.warn({ flowId: req.flowId, msg: 'invalidateUserSessions failed after account delete', err: String(err) });
  }
  next();
}
