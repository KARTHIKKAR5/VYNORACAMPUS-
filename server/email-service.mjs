let nodemailer = null;

async function getTransport() {
  if (nodemailer) return nodemailer;
  nodemailer = (await import('nodemailer')).default;
  return nodemailer;
}

export async function sendEmail({ to, subject, text, html }) {
  const provider = (process.env.EMAIL_PROVIDER || 'console').toLowerCase();
  if (provider === 'console' || provider === 'mock') {
    console.info('[Email] Mock delivery', { to, subject });
    return { provider, status: 'MOCK_DELIVERED', attempt: 1 };
  }
  if (provider === 'smtp') {
    if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) {
      throw new Error('SMTP_HOST and SMTP_FROM must be configured.');
    }
    const transporter = (await getTransport()).createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false') === 'true',
      auth: process.env.SMTP_USER ? {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASSWORD
      } : undefined
    });
    let lastError;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const result = await transporter.sendMail({
          from: process.env.SMTP_FROM,
          to,
          subject,
          text,
          html
        });
        console.info('[Email] SMTP delivery', { to, subject, messageId: result.messageId });
        return { provider: 'smtp', status: 'DELIVERED', attempt, messageId: result.messageId };
      } catch (error) {
        lastError = error;
        console.warn(`[Email] Delivery attempt ${attempt} failed`, { to, error: error.message });
      }
    }
    throw new Error(`Email delivery failed after 2 attempts: ${lastError?.message || 'Unknown error'}`);
  }
  throw new Error(`Unsupported EMAIL_PROVIDER: ${provider}`);
}

export function clubHeadInvitationTemplate({ name, activationUrl, expiresInHours = 24 }) {
  return {
    subject: 'VYNORA Campus+ Club Head account invitation',
    text: `Hello ${name},\n\nYou have been invited to manage a VYNORA campus club.\nActivate your account within ${expiresInHours} hours:\n${activationUrl}\n\nThis invitation is single-use.`,
    html: `<p>Hello ${name},</p><p>You have been invited to manage a VYNORA campus club.</p><p><a href="${activationUrl}">Activate your Club Head account</a></p><p>This invitation expires in ${expiresInHours} hours and is single-use.</p>`
  };
}
