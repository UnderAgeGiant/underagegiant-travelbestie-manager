import { Request, Response, NextFunction } from 'express';
import { signToken } from '../../lib/jwt';
import { deliverRefreshToken } from '../../lib/refresh-cookie';

export async function signRefreshedTokenMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user  = req.foundUser!;
    const token = signToken({ userId: user.id, email: user.email, name: user.name });
    req.result = { token, user: { name: user.name, email: user.email, countryOfResidence: user.countryOfResidence, homePlace: user.homePlace, username: user.username, firstPlanAvailable: user.firstPlanUsedAt === null } };
    // validateAndRotate already rotated the stored token; hand the new raw value back (cookie or body).
    deliverRefreshToken(req, res, req.newRawRefreshToken!);
    next();
  } catch (err) { next(err); }
}
