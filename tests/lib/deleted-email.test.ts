import { hashDeletedEmail } from '../../src/lib/deleted-email';
import { validateProductionSecrets } from '../../src/lib/validate-env';

describe('hashDeletedEmail', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  it('normalises case and whitespace', () => {
    expect(hashDeletedEmail(' Ana@Mail.com ')).toBe(hashDeletedEmail('ana@mail.com'));
  });

  it('returns 64 hex chars', () => {
    expect(hashDeletedEmail('ana@mail.com')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('depends on the pepper', () => {
    process.env.DELETED_EMAIL_PEPPER = 'a';
    const a = hashDeletedEmail('ana@mail.com');
    process.env.DELETED_EMAIL_PEPPER = 'b';
    expect(hashDeletedEmail('ana@mail.com')).not.toBe(a);
  });

  it('throws in production without a pepper', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.DELETED_EMAIL_PEPPER;
    expect(() => hashDeletedEmail('ana@mail.com')).toThrow(/DELETED_EMAIL_PEPPER/);
  });

  it('validateProductionSecrets requires the pepper', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'strong-unique-secret';
    process.env.RSA_PRIVATE_KEY = 'pem';
    delete process.env.DELETED_EMAIL_PEPPER;
    expect(() => validateProductionSecrets()).toThrow(/DELETED_EMAIL_PEPPER/);
  });
});
