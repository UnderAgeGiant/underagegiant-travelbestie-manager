import { Request, Response, NextFunction } from 'express';
import { sendDataDeletionRequestEmail } from '../lib/email';
import { respondError } from '../lib/respond-error';
import { logger } from '../lib/logger';

/** F89: a 201 means the email went out; any failure (inbox unset, SMTP down) is a 503 so no request is silently lost. */
export async function submitDataDeletionRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await sendDataDeletionRequestEmail(req.body);
  } catch (err) {
    logger.error({ msg: 'data deletion request email failed', flowId: req.flowId, err: (err as Error).message });
    respondError(req, res, 503, { error: 'No pudimos enviar tu solicitud. Inténtalo más tarde.', code: 'DELETION_UNAVAILABLE' });
    return;
  }
  req.result = { ok: true };
  next();
}
