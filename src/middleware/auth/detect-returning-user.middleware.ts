import { Request, Response, NextFunction, RequestHandler } from 'express';
import { IAccountRepository } from '../../repositories/interfaces/account.repository';
import { hashDeletedEmail } from '../../lib/deleted-email';
import { logger } from '../../lib/logger';

/** F90 register step: an email that belonged to a deleted account gets no welcome Token,
 *  no free first plan and no referral. Fail-open: a lookup error registers a normal user. */
export function makeDetectReturningUser(accountRepo?: IAccountRepository): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!accountRepo) return next();
    try {
      if (await accountRepo.isDeletedEmail(hashDeletedEmail(req.body.email as string))) req.returningUser = true;
    } catch (err) {
      logger.warn({ msg: 'Returning-user check failed', flowId: req.flowId, err: String(err) });
    }
    next();
  };
}
