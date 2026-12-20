import { createHmac } from 'crypto';

/** HMAC of a deleted account's email (F90): lets register spot a returning user without keeping the address. */
export function hashDeletedEmail(email: string): string {
  const pepper = process.env.DELETED_EMAIL_PEPPER;
  if (!pepper && process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: DELETED_EMAIL_PEPPER must be set in production.');
  }
  return createHmac('sha256', pepper || 'dev-deleted-email-pepper')
    .update(email.trim().toLowerCase())
    .digest('hex');
}
