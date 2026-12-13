const mockSendMail = jest.fn().mockResolvedValue({});
jest.mock('nodemailer', () => ({ __esModule: true, default: { createTransport: () => ({ sendMail: mockSendMail }) } }));

import { sendDataDeletionRequestEmail } from '../../src/lib/email';

describe('sendDataDeletionRequestEmail', () => {
  beforeEach(() => {
    mockSendMail.mockClear();
    process.env.DATA_DELETION_INBOX = 'owner@example.test';
  });
  afterAll(() => { delete process.env.DATA_DELETION_INBOX; });

  it('sends to DATA_DELETION_INBOX with Reply-To = requester and the scope in the subject', async () => {
    await sendDataDeletionRequestEmail({ email: 'ana@example.com', scope: 'instagram' });
    expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'owner@example.test', replyTo: 'ana@example.com',
      subject: 'Solicitud de eliminación de datos — instagram',
    }));
    expect(mockSendMail.mock.calls[0][0].html).toContain('Solo datos de Instagram');
    expect(mockSendMail.mock.calls[0][0].text).toContain('Alcance: Solo datos de Instagram');
  });

  it('escapes every user value', async () => {
    await sendDataDeletionRequestEmail({ email: 'ana@example.com', scope: 'account',
      username: '<b>ana</b>', instagramUsername: '"ig"', comments: '<script>x</script>' });
    const html = mockSendMail.mock.calls[0][0].html as string;
    expect(html).not.toMatch(/<script>|<b>ana/);
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(html).toContain('&quot;ig&quot;');
  });

  it('throws when DATA_DELETION_INBOX is unset, without sending', async () => {
    delete process.env.DATA_DELETION_INBOX;
    await expect(sendDataDeletionRequestEmail({ email: 'a@b.co', scope: 'account' }))
      .rejects.toThrow('DATA_DELETION_INBOX is not set');
    expect(mockSendMail).not.toHaveBeenCalled();
  });
});
