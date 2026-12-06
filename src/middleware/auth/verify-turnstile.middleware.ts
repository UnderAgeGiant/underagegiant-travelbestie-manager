import { Request, Response, NextFunction } from 'express';
import { respondError } from '../../lib/respond-error';
import { logger } from '../../lib/logger';

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * F88: confirms the client's Turnstile token with Cloudflare. A no-op while TURNSTILE_SECRET_KEY
 * is unset (the rollout switch); read per call so tests can toggle it.
 * ponytail: fails closed — a Cloudflare outage blocks login/sign-up rather than opening a bypass.
 * Add a short fail-open window if outages ever matter more than bots.
 */
export async function verifyTurnstile(req: Request, res: Response, next: NextFunction): Promise<void> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) { next(); return; }

  const token = req.body?.turnstileToken as string | undefined;
  if (!token) {
    respondError(req, res, 400, { error: 'Completa la verificación de seguridad.', code: 'CAPTCHA_REQUIRED' });
    return;
  }

  let outcome: { success?: boolean; 'error-codes'?: string[] };
  try {
    const cf = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({ secret, response: token, remoteip: req.ip ?? '' }),
      signal: AbortSignal.timeout(5000),
    });
    if (!cf.ok) throw new Error(`siteverify HTTP ${cf.status}`);
    outcome = await cf.json() as typeof outcome;
  } catch (err) {
    logger.error({ msg: 'turnstile siteverify unavailable', flowId: req.flowId, err: (err as Error).message });
    respondError(req, res, 503, { error: 'No pudimos verificar la seguridad. Inténtalo en unos minutos.', code: 'CAPTCHA_UNAVAILABLE' });
    return;
  }

  if (outcome.success !== true) {
    logger.warn({ msg: 'turnstile rejected', flowId: req.flowId, errorCodes: outcome['error-codes'] ?? [] });
    respondError(req, res, 403, { error: 'La verificación de seguridad falló. Inténtalo de nuevo.', code: 'CAPTCHA_FAILED' });
    return;
  }

  delete req.body.turnstileToken;
  next();
}
