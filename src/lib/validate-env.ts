const DEV_JWT_DEFAULT = 'dev-secret-change-in-production';

/** Throw at startup if required auth secrets are missing or insecure in production.
 *  No-op outside production so local/test runs keep working with dev defaults. */
export function validateProductionSecrets(): void {
  if (process.env.NODE_ENV !== 'production') return;

  const jwt = process.env.JWT_SECRET;
  if (!jwt || jwt === DEV_JWT_DEFAULT) {
    throw new Error('FATAL: JWT_SECRET must be set to a strong unique value in production.');
  }

  const rsa = process.env.RSA_PRIVATE_KEY;
  if (!rsa || rsa.trim() === '') {
    throw new Error('FATAL: RSA_PRIVATE_KEY must be set in production to decrypt credentials.');
  }

  if (!process.env.DELETED_EMAIL_PEPPER) {
    throw new Error('FATAL: DELETED_EMAIL_PEPPER must be set in production (F90 returning-user check).');
  }

  // The Capacitor app's origins (capacitor://localhost on iOS, https://localhost on Android) are
  // allowed as extra entries, but the web origin must be there too, and first (MercadoPago back_urls
  // and web-push links use the first entry).
  const origins = (process.env.FRONTEND_ORIGIN ?? '').split(',').map(o => o.trim()).filter(Boolean);
  if (origins.length === 0 || isLocalOrigin(origins[0])) {
    throw new Error('FATAL: FRONTEND_ORIGIN must start with the public web origin in production.');
  }
}

function isLocalOrigin(origin: string): boolean {
  try { return ['localhost', '127.0.0.1'].includes(new URL(origin).hostname); } catch { return true; }
}
