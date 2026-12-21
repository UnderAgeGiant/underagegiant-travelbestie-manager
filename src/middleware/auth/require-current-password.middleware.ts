import { Request, Response, NextFunction } from 'express';
import * as bcrypt from 'bcryptjs';
import { respondError } from '../../lib/respond-error';

/** F90: account deletion always needs the current password. Runs after user.findById. */
export async function requireCurrentPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.foundUser) { respondError(req, res, 401, { error: 'account_deleted' }); return; }
  const currentPassword = req.body.currentPassword as string | undefined;
  if (!currentPassword) {
    respondError(req, res, 400, { error: 'Se requiere la contraseña actual para eliminar la cuenta.' });
    return;
  }
  try {
    if (!(await bcrypt.compare(currentPassword, req.foundUser.passwordHash))) {
      respondError(req, res, 400, { error: 'La contraseña actual es incorrecta.' });
      return;
    }
    next();
  } catch (err) { next(err); }
}
