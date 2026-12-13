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
