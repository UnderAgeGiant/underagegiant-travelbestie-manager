import { Request, Response, NextFunction } from 'express';
import { IFavoriteRepository } from '../../repositories/interfaces/favorite.repository.interface';
import { SharedTripPayload } from '../../types';

export function makeFavoriteToggle(repo: IFavoriteRepository) {
  return async function favoriteToggle(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const source = req.result as SharedTripPayload;
      req.result = await repo.toggle(req.user!.userId, source.tripId);
      next();
    } catch (err) { next(err); }   // Express 4 drops async rejections; a stale JWT's FK error → 401 (F90)
  };
}
