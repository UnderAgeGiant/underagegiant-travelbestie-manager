import { Request, Response, NextFunction } from 'express';
import { getStoredOtpCodeFor, generateOtpCode, storeOtpFor, deleteOtpFor } from '../../lib/otp';
import { registerFailedAttempt, clearAttempts } from '../../lib/otp-attempts';
import { sendOtpEmail } from '../../lib/email';
import { respondError } from '../../lib/respond-error';
import { logger } from '../../lib/logger';

export async function verifyOtpMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const email = (req.body.email as string).toLowerCase();
  const otp   = req.body.otp !== undefined ? String(req.body.otp).trim() : '';

  try {
    const storedCode = await getStoredOtpCodeFor('register', email);

    if (!storedCode) {
      res.status(400).json({ error: 'Código expirado o no solicitado. Por favor solicita un nuevo código.' });
      return;
    }

    if (storedCode !== otp) {
      const locked = await registerFailedAttempt('register', email);
      if (locked) {
        logger.warn({ msg: 'Register OTP attempt limit reached', flowId: req.flowId, email });
        respondError(req, res, 429, { error: 'Demasiados intentos. Solicita un nuevo código más tarde.' });
        return;
      }
      // Auto-renew: discard the old code, generate and email a fresh one
      const newCode = generateOtpCode();
      await storeOtpFor('register', email, newCode);
      await sendOtpEmail(email, newCode);
      logger.info({ msg: 'OTP mismatch — renewed and sent', flowId: req.flowId, email });
      res.status(400).json({ error: 'Código incorrecto. Se ha enviado un nuevo código a tu email.' });
      return;
    }

    // Valid — consume the code (single use)
    await deleteOtpFor('register', email);
    await clearAttempts('register', email);
    next();
  } catch (err) {
    logger.error({ msg: 'OTP verification error', flowId: req.flowId, email, err });
    res.status(500).json({ error: 'Error al verificar el código. Intenta de nuevo.' });
  }
}
