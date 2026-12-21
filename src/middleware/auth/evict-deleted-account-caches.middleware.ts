import { Request, Response, NextFunction } from 'express';
import { seoSharedCacheKey, seoCityPlansCacheKey, SEO_SITEMAP_CACHE_KEY } from '../../lib/seo';
import { feedFirstPageCacheKey } from '../../controllers/trip.controller';

/** F90: after the delete, drop the public caches that still list the user's shared trips (deleted, or
 *  transferred with the old owner's name): /seo/shared/:id, /seo/city/:id/plans, the first /feed page, the sitemap.
 *  Same keys as evict-unshared-caches. Non-fatal: each entry expires on its own TTL. */
export async function evictDeletedAccountCaches(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const shared = req.accountDeletion?.sharedTrips ?? [];
  const keys = [
    feedFirstPageCacheKey(), SEO_SITEMAP_CACHE_KEY,
    ...shared.map(t => seoSharedCacheKey(t.shareId)),
    ...new Set(shared.flatMap(t => t.cityIds).map(seoCityPlansCacheKey)),
  ];
  try {
    const { redis } = await import('../../lib/redis');
    await redis.del(...keys);
  } catch { /* non-fatal */ }
  next();
}
