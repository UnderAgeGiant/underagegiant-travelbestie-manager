const mockSendMail = jest.fn().mockResolvedValue({});
jest.mock('nodemailer', () => ({ __esModule: true, default: { createTransport: () => ({ sendMail: mockSendMail }) } }));

import {
  sendCollaboratorInviteEmail, sendKarmaConfirmationEmail, sendOtpEmail, sendWelcomeEmail,
} from '../../src/lib/email';

beforeEach(() => mockSendMail.mockClear());

describe('email content: escaping', () => {
  it('escapes inviter name and trip title in the invite email', async () => {
    await sendCollaboratorInviteEmail('a@b.cl', '<a href="https://evil.example">Tripilove</a>', 'Viaje <b>$&</b>');
    const { html } = mockSendMail.mock.calls[0][0];
    expect(html).not.toContain('<a href="https://evil.example">');
    expect(html).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;');
    expect(html).toContain('Viaje &lt;b&gt;$&amp;&lt;/b&gt;');
  });

  it('escapes the user name, package label and capture id', async () => {
    await sendWelcomeEmail('a@b.cl', '<img src=x>');
    expect(mockSendMail.mock.calls[0][0].html).toContain('&lt;img src=x&gt;');
    await sendKarmaConfirmationEmail('a@b.cl', '<img src=x>', 10, 'Pack <i>', '1000', 'CLP', 'cap<1>', 20);
    const html = mockSendMail.mock.calls[1][0].html;
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).toContain('Pack &lt;i&gt;');
    expect(html).toContain('cap&lt;1&gt;');
  });
});

describe('email content: plain-text parts and subjects', () => {
  it('OTP: plain subject, code in the text part', async () => {
    await sendOtpEmail('a@b.cl', '123456');
    const m = mockSendMail.mock.calls[0][0];
    expect(m.subject).toBe('Tu código de verificación de Tripilove');
    expect(m.text).toContain('123456');
  });

  it('every user email has a text part, no emoji and no "Karma" in the subject', async () => {
    await sendOtpEmail('a@b.cl', '1');
    await sendWelcomeEmail('a@b.cl', 'Ana');
    await sendKarmaConfirmationEmail('a@b.cl', 'Ana', 10, 'Pack', '1000', 'CLP', 'c1', 20);
    await sendCollaboratorInviteEmail('a@b.cl', 'Ana', 'Viaje');
    for (const [m] of mockSendMail.mock.calls) {
      expect(m.text?.length).toBeGreaterThan(20);
      expect(m.subject).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(`${m.subject}\n${m.text}`).not.toMatch(/karma/i);
    }
    expect(mockSendMail.mock.calls[2][0].subject).toBe('Compraste 10 Token en Tripilove');
  });

  it('raw values in subject and text, single-line subject', async () => {
    await sendCollaboratorInviteEmail('a@b.cl', "O'Brien\r\nBcc: x@evil.example", 'Viaje & más');
    const m = mockSendMail.mock.calls[0][0];
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.subject).toContain("O'Brien");
    expect(m.text).toContain('"Viaje & más"');
    expect(m.text).not.toContain('&amp;');
  });
});

describe('email content: links and OTP copy', () => {
  it('no dead links or leftover placeholders in any user email', async () => {
    await sendOtpEmail('a@b.cl', '1');
    await sendWelcomeEmail('a@b.cl', 'Ana');
    await sendKarmaConfirmationEmail('a@b.cl', 'Ana', 10, 'Pack', '1000', 'CLP', 'c1', 20);
    await sendCollaboratorInviteEmail('a@b.cl', 'Ana', 'Viaje');
    for (const [m] of mockSendMail.mock.calls) {
      expect(m.html).not.toContain('href="#"');
      expect(m.html).not.toMatch(/\{[a-z_]+\}/);
      expect(m.html).toContain('https://tripilove.com/privacy');
      expect(m.html).not.toMatch(/Cancelar suscripción|Centro de ayuda/);
    }
  });

  it('account-deletion code says what it is for and what to do if it was not you', async () => {
    await sendOtpEmail('a@b.cl', '654321', 'delete');
    const m = mockSendMail.mock.calls[0][0];
    expect(m.subject).toBe('Tu código para eliminar tu cuenta de Tripilove');
    for (const part of [m.html, m.text]) {
      expect(part).toContain('654321');
      expect(part).toMatch(/eliminar tu cuenta/);
      expect(part).toMatch(/cambia tu contraseña/);
    }
    expect(m.html).not.toMatch(/\{[a-z_]+\}/);
  });

  it('OTP copy fits sign-up, email change and password reset', async () => {
    await sendOtpEmail('a@b.cl', '1');
    expect(mockSendMail.mock.calls[0][0].html).not.toMatch(/registrarte|activar tu cuenta|creaste una cuenta/);
  });
});
