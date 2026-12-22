import { Request, Response, NextFunction } from 'express';
import { signToken } from '../../lib/jwt';
import { issueRefreshToken } from '../../lib/refresh-tokens';
import { deliverRefreshToken } from '../../lib/refresh-cookie';
import { isAppClient } from '../../lib/client-kind';

export async function signTokenMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user         = req.foundUser!;
    const token        = signToken({ userId: user.id, email: user.email, name: user.name });
    const refreshToken = await issueRefreshToken(user.id, isAppClient(req) ? 'app' : 'web');
    req.result = { token, user: { name: user.name, email: user.email, countryOfResidence: user.countryOfResidence, homePlace: user.homePlace, username: user.username, firstPlanAvailable: user.firstPlanUsedAt === null } };
    // Web: HttpOnly cookie only, never the JSON body (F-5). App (X-Client: app): the body (F28).
    deliverRefreshToken(req, res, refreshToken);
    next();
  } catch (err) { next(err); }
}
