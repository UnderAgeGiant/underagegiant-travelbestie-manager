import { Request, Response, NextFunction } from 'express';
import { getStoredOtpCodeFor, generateOtpCode, storeOtpFor, deleteOtpFor } from '../../lib/otp';
import { registerFailedAttempt, clearAttempts } from '../../lib/otp-attempts';
import { takeOtpEmailSlot } from '../../lib/otp-email-cap';
import { sendOtpEmail } from '../../lib/email';
import { respondError } from '../../lib/respond-error';
import { logger } from '../../lib/logger';

/** F90: same rules as verify-profile-otp, scope 'delete', keyed by the account email. */
export async function verifyDeleteOtpMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const email = req.foundUser!.email.toLowerCase();
  const otp = req.body.otp as string | undefined;
  if (!otp) { respondError(req, res, 400, { error: 'Se requiere el código de verificación.' }); return; }

  try {
    const storedCode = await getStoredOtpCodeFor('delete', email);
    if (!storedCode) {
      respondError(req, res, 400, { error: 'Código expirado o no solicitado. Solicita un nuevo código.' });
      return;
    }
    if (storedCode !== otp) {
      if (await registerFailedAttempt('delete', email)) {
        await deleteOtpFor('delete', email); // locked: no guess works until a new code is requested
        respondError(req, res, 429, { error: 'Demasiados intentos. Solicita un nuevo código más tarde.' });
        return;
      }
      if (!(await takeOtpEmailSlot(email))) {
        respondError(req, res, 400, { error: 'Código incorrecto. Revisa el último código que te enviamos.' });
        return;
      }
      const newCode = generateOtpCode();
      await storeOtpFor('delete', email, newCode);
      await sendOtpEmail(email, newCode, 'delete');
      logger.info({ msg: 'Delete OTP mismatch — renewed and sent', flowId: req.flowId, userId: req.foundUser!.id });
      respondError(req, res, 400, { error: 'Código incorrecto. Se ha enviado un nuevo código a tu correo.' });
      return;
    }
    await deleteOtpFor('delete', email);
    await clearAttempts('delete', email);
    next();
  } catch (err) {
    next(err);
  }
}
