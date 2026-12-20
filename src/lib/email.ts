import nodemailer from 'nodemailer';
import * as fs from 'fs';
import * as path from 'path';
import { logger } from './logger';
import { escapeHtml } from './escape-html';
import type { DataDeletionRequest } from '../schemas/data-deletion.schemas';

/** Replaces `{key}` placeholders with HTML-escaped values (function replacer: no `$&` expansion). */
function fill(html: string, values: Record<string, string>): string {
  return html.replace(/\{([a-z_]+)\}/g, (m, key: string) => (key in values ? escapeHtml(values[key]) : m));
}

const TEMPLATE_PATH = path.join(__dirname, '..', 'templates', 'Welcome-Email.html');

function loadTemplate(userName: string): string {
  const html = fs.readFileSync(TEMPLATE_PATH, 'utf-8');
  return fill(html, { user_name: userName });
}

/** Collapses line breaks so a user value can't add mail headers through the subject. */
function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, ' ');
}

function createTransport() {
  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT ?? 587),
    secure: process.env.EMAIL_SECURE === 'true',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
}

const KARMA_CONFIRMATION_TEMPLATE_PATH = path.join(__dirname, '..', 'templates', 'Karma-Confirmation-Email.html');

const OTP_TEMPLATE_PATH = path.join(__dirname, '..', 'templates', 'OTP-Email.html');

const COLLABORATOR_INVITE_TEMPLATE_PATH = path.join(__dirname, '..', 'templates', 'Collaborator-Invite-Email.html');

function loadCollaboratorInviteTemplate(inviterName: string, tripTitle: string): string {
  const html = fs.readFileSync(COLLABORATOR_INVITE_TEMPLATE_PATH, 'utf-8');
  return fill(html, { inviter_name: inviterName, trip_title: tripTitle });
}

/** Copy per OTP use. 'delete' (F90) names the action, so a leaked password doesn't pass as a routine code. */
const OTP_COPY = {
  verify: {
    subject: 'Tu código de verificación de Tripilove',
    intro:   '¡Hola! 👋 Ingresa este código en la pantalla donde lo pediste:',
    footer:  'Si no pediste este código, puedes ignorar este mensaje con tranquilidad — nadie podrá usarlo sin acceso a tu correo.',
    text:    'Si no lo pediste, ignora este mensaje.',
  },
  delete: {
    subject: 'Tu código para eliminar tu cuenta de Tripilove',
    intro:   'Pediste eliminar tu cuenta de Tripilove. Ingresa este código para confirmarlo. La eliminación es definitiva:',
    footer:  'Si no fuiste tú, no ingreses este código y cambia tu contraseña: alguien la conoce.',
    text:    'Este código sirve para eliminar tu cuenta de Tripilove, de forma definitiva.\n\nSi no fuiste tú, no lo ingreses y cambia tu contraseña: alguien la conoce.',
  },
} as const;
export type OtpPurpose = keyof typeof OTP_COPY;

function loadOtpTemplate(otpCode: string, purpose: OtpPurpose): string {
  const html = fs.readFileSync(OTP_TEMPLATE_PATH, 'utf-8');
  return fill(html, { otp_code: otpCode, otp_intro: OTP_COPY[purpose].intro, otp_footer: OTP_COPY[purpose].footer });
}

function loadKarmaTemplate(
  userName: string,
  karmaAmount: number,
  packageLabel: string,
  amount: string,
  currency: string,
  captureId: string,
  purchaseDate: string,
  newBalance: number,
): string {
  const html = fs.readFileSync(KARMA_CONFIRMATION_TEMPLATE_PATH, 'utf-8');
  return fill(html, {
    user_name: userName, karma_amount: String(karmaAmount), package_label: packageLabel, amount,
    currency, capture_id: captureId, purchase_date: purchaseDate, new_balance: String(newBalance),
  });
}

export async function sendKarmaConfirmationEmail(
  toEmail: string,
  userName: string,
  karmaAmount: number,
  packageLabel: string,
  amount: string,
  currency: string,
  captureId: string,
  newBalance: number,
): Promise<void> {
  const transporter = createTransport();
  const purchaseDate = new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago' });
  const html = loadKarmaTemplate(userName, karmaAmount, packageLabel, amount, currency, captureId, purchaseDate, newBalance);

  await transporter.sendMail({
    from:    process.env.EMAIL_FROM ?? process.env.EMAIL_USER,
    to:      toEmail,
    subject: `Compraste ${karmaAmount} Token en Tripilove`,
    html,
    text: `¡Hola ${userName}!\n\nTu pago fue confirmado: sumamos ${karmaAmount} Token a tu cuenta. Tu nuevo saldo es ${newBalance} Token.\n\n`
      + `Paquete: ${packageLabel}\nTotal cobrado: ${currency} ${amount}\nFecha: ${purchaseDate}\nID de transacción: ${captureId}\n\n`
      + 'Tripilove · https://tripilove.com',
  });

  logger.info({ msg: 'karma confirmation email sent', email: toEmail, karmaAmount });
}

export async function sendOtpEmail(toEmail: string, otpCode: string, purpose: OtpPurpose = 'verify'): Promise<void> {
  const transporter = createTransport();
  const copy = OTP_COPY[purpose];
  const html = loadOtpTemplate(otpCode, purpose);
  await transporter.sendMail({
    from: process.env.EMAIL_FROM ?? process.env.EMAIL_USER,
    to:   toEmail,
    subject: copy.subject,
    html,
    text: `Tu código de verificación de Tripilove es: ${otpCode}\n\nCaduca en 5 minutos. Nunca compartas este código con nadie.\n\n`
      + `${copy.text}\n\nTripilove · https://tripilove.com`,
  });
  logger.info({ msg: 'OTP email sent', email: toEmail });
}

export async function sendWelcomeEmail(toEmail: string, userName: string): Promise<void> {
  const transporter = createTransport();
  const html = loadTemplate(userName);

  await transporter.sendMail({
    from: process.env.EMAIL_FROM ?? process.env.EMAIL_USER,
    to: toEmail,
    subject: 'Te damos la bienvenida a Tripilove',
    html,
    text: `¡Hola ${userName}!\n\nTu cuenta de Tripilove está lista. Empiezas con 10 Token gratis para guardar y compartir viajes.\n\n`
      + 'Empieza a planificar: https://tripilove.com\n\nTripilove · https://tripilove.com/privacy',
  });

  logger.info({ msg: 'welcome email sent', email: toEmail });
}

export async function sendCollaboratorInviteEmail(toEmail: string, inviterName: string, tripTitle: string): Promise<void> {
  const transporter = createTransport();
  const html = loadCollaboratorInviteTemplate(inviterName, tripTitle);

  await transporter.sendMail({
    from: process.env.EMAIL_FROM ?? process.env.EMAIL_USER,
    to: toEmail,
    subject: `${oneLine(inviterName)} te invitó a colaborar en un viaje en Tripilove`,
    html,
    text: `¡Hola!\n\n${inviterName} te agregó como colaborador del viaje "${tripTitle}" en Tripilove.\n\n`
      + 'Inicia sesión y busca el viaje en "Mis viajes" → "Invitaciones pendientes" para aceptar: https://tripilove.com\n\n'
      + 'Tripilove · https://tripilove.com',
  });

  logger.info({ msg: 'collaborator invite email sent', email: toEmail });
}

const DELETION_SCOPE_LABEL: Record<DataDeletionRequest['scope'], string> = {
  account: 'Toda la cuenta',
  instagram: 'Solo datos de Instagram',
};

/** F89: emails one data-deletion request to the owner's inbox (DATA_DELETION_INBOX, never in code).
 *  Throws when the inbox is unset; transport errors propagate. */
export async function sendDataDeletionRequestEmail(req: DataDeletionRequest): Promise<void> {
  const inbox = process.env.DATA_DELETION_INBOX;
  if (!inbox) throw new Error('DATA_DELETION_INBOX is not set');

  const received = new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago' });
  const rows: [string, string][] = [
    ['Email', req.email],
    ['Usuario Tripilove', req.username ?? '—'],
    ['Usuario Instagram', req.instagramUsername ?? '—'],
    ['Alcance', DELETION_SCOPE_LABEL[req.scope]],
    ['Comentarios', req.comments ?? '—'],
    ['Recibida', `${received} (America/Santiago)`],
  ];
  const html = `<table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:14px">${
    rows.map(([k, v]) => `<tr><th align="left" valign="top">${k}</th><td style="white-space:pre-wrap">${escapeHtml(v)}</td></tr>`).join('')
  }</table>`;

  await createTransport().sendMail({
    from: process.env.EMAIL_FROM ?? process.env.EMAIL_USER,
    to: inbox,
    replyTo: req.email,
    subject: `Solicitud de eliminación de datos — ${req.scope}`,
    html,
    text: rows.map(([k, v]) => `${k}: ${v}`).join('\n'),
  });

  logger.info({ msg: 'data deletion request email sent', scope: req.scope });
}
