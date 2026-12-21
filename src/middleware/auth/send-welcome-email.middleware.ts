import { Request, Response, NextFunction } from 'express';
import { waitUntil } from '@vercel/functions';
import { sendWelcomeEmail } from '../../lib/email';
import { logger } from '../../lib/logger';

export const sendWelcomeEmailMiddleware = (req: Request, _res: Response, next: NextFunction): void => {
  const { name, email } = req.foundUser ?? {};
  // F90: the welcome copy promises 10 Token; a returning (deleted) email doesn't get them.
  if (name && email && !req.returningUser) {
    waitUntil(
      sendWelcomeEmail(email, name).catch((err: Error) =>
        logger.error({ msg: 'welcome email failed', email, err: err.message })
      )
    );
  }
  next();
};
