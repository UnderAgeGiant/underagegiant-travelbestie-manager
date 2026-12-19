import { Request, Response, NextFunction } from 'express';
import { generateOtpCode, storeOtpFor } from '../../lib/otp';
import { clearAttempts } from '../../lib/otp-attempts';
import { sendOtpEmail } from '../../lib/email';
import { logger } from '../../lib/logger';

export async function generateOtpMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const email = (req.body.email as string).toLowerCase();
  const code = generateOtpCode();
  try {
    await storeOtpFor('register', email, code);
    await clearAttempts('register', email); // a new code gets a fresh 5-guess budget
    await sendOtpEmail(email, code);
    logger.info({ msg: 'OTP generated and sent', flowId: req.flowId, email });
    req.result = { message: 'Código de verificación enviado. Revisa tu email.' };
    next();
  } catch (err) {
    logger.error({ msg: 'Failed to generate/send OTP', flowId: req.flowId, email, err });
    res.status(500).json({ error: 'No se pudo enviar el código de verificación. Intenta de nuevo.' });
  }
}
