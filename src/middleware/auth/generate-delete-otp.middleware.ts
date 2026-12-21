import { Request, Response, NextFunction } from 'express';
import { generateOtpCode, storeOtpFor } from '../../lib/otp';
import { clearAttempts } from '../../lib/otp-attempts';
import { sendOtpEmail } from '../../lib/email';
import { logger } from '../../lib/logger';

/** F90: emails the deletion code to the account's own address. */
export async function generateDeleteOtpMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const email = req.foundUser!.email.toLowerCase();
  const code = generateOtpCode();
  try {
    await storeOtpFor('delete', email, code);
    await clearAttempts('delete', email); // a new code gets a fresh 5-guess budget
    await sendOtpEmail(email, code, 'delete');
    logger.info({ msg: 'Delete OTP generated and sent', flowId: req.flowId, userId: req.foundUser!.id });
    req.result = { message: 'Te enviamos un código a tu correo para confirmar la eliminación.' };
    next();
  } catch (err) {
    next(err);
  }
}
