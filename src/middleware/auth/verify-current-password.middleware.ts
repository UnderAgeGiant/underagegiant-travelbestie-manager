import { Request, Response, NextFunction } from 'express';
import * as bcrypt from 'bcryptjs';
import { respondError } from '../../lib/respond-error';

/** Password and email changes both need the current password (N-4: a stolen session must not move the account). */
export async function verifyCurrentPasswordMiddleware(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  if (!req.body.newPassword && !req.body.newEmail) { next(); return; }

  const currentPassword = req.body.currentPassword as string | undefined;
  if (!currentPassword) {
    respondError(req, res, 400, {
      error: req.body.newPassword
        ? 'Se requiere la contraseña actual para cambiarla.'
        : 'Se requiere la contraseña actual para cambiar el correo.',
    });
    return;
  }

  try {
    if (!(await bcrypt.compare(currentPassword, req.foundUser!.passwordHash))) {
      respondError(req, res, 400, { error: 'La contraseña actual es incorrecta.' });
      return;
    }
    next();
  } catch (err) { next(err); }
}
