import { Request, Response, NextFunction } from 'express';
import { logger } from '../lib/logger';
import { resolveUserKey } from '../lib/request-identity';

interface HttpError extends Error { status?: number; code?: string; detail?: string; }

export function errorHandler(err: HttpError, req: Request, res: Response, _next: NextFunction): void {
  // F90: an FK to users failed. The caller's own row gone (stale JWT of a deleted account) → 401 so the
  // client logs out; another user gone (the target of a follow, invite, …) → 404.
  if (err.code === '23503' && /table "users"/.test(err.detail ?? '')) {
    const missingId = /Key \([^)]*\)=\(([^)]*)\)/.exec(err.detail ?? '')?.[1];
    const self = !!req.user && missingId === req.user.userId;
    logger.warn({ flowId: req.flowId, method: req.method, path: req.originalUrl, userId: req.user?.userId ?? null, msg: self ? 'FK to users: caller account deleted' : 'FK to users: target user missing' });
    if (self) res.status(401).json({ error: 'account_deleted' });
    else res.status(404).json({ error: 'Not found' });
    return;
  }
  const status = err.status ?? 500;
  const message = status < 500 ? err.message : 'Internal server error';
  const userId = req.user?.userId ?? null;
  const userKey = resolveUserKey(req);
  if (status >= 500) {
    logger.error({ flowId: req.flowId, method: req.method, path: req.originalUrl, userId, userKey, status, msg: err.message, stack: err.stack });
  } else if (status >= 400) {
    logger.warn({ flowId: req.flowId, method: req.method, path: req.originalUrl, userId, userKey, status, msg: err.message });
  }
  res.status(status).json({ error: message });
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Not found' });
}
