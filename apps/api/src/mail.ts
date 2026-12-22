import type { FastifyBaseLogger } from 'fastify';
import nodemailer from 'nodemailer';
import type { Config } from './config.js';

interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  sendPasswordReset(to: string, token: string, tuitionName?: string): Promise<void>;
  /** Mail "sent" by the log transport, newest last. Only set for that transport, for tests and local use. */
  outbox?: Mail[];
}

// Keep the provider private: callers can request a reset, not choose arbitrary email content.
export function createMailer(config: Config, log: FastifyBaseLogger): Mailer {
  const transport = createTransport(config, log);
  return {
    outbox: transport.outbox,
    sendPasswordReset(to, token, tuitionName) {
      const link = `${config.WEB_ORIGIN}/reset-password?token=${encodeURIComponent(token)}`;
      const account = tuitionName ? `${tuitionName} account` : 'Tuitioni profile';
      return transport.send({
        to,
        subject: `Reset your ${tuitionName ?? 'Tuitioni'} password`,
        text: `Someone asked to reset the password for your ${account}.\n\nChoose a new password here (the link works once, for one hour):\n${link}\n\nIf this was not you, ignore this email. Your password has not changed.`,
      });
    },
  };
}

/**
 * `log` writes the email to the server log instead of sending it (local development, where the
 * reset link is read from the log). `resend` uses HTTPS on hosts that block outbound SMTP.
 */
function createTransport(
  config: Config,
  log: FastifyBaseLogger,
): { send(mail: Mail): Promise<void>; outbox?: Mail[] } {
  if (config.MAIL_TRANSPORT === 'resend') {
    return {
      send: async (mail) => {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ from: config.MAIL_FROM, ...mail }),
          signal: AbortSignal.timeout(10_000),
          redirect: 'error',
        });
        // The caller logs errors. Never include the message, reset link or provider body.
        await response.body?.cancel();
        if (!response.ok) throw new Error(`Resend rejected email (HTTP ${response.status})`);
      },
    };
  }
  if (config.MAIL_TRANSPORT === 'smtp' && config.SMTP_URL) {
    const transport = nodemailer.createTransport(config.SMTP_URL);
    return {
      send: async (mail) => {
        await transport.sendMail({ from: config.MAIL_FROM, ...mail });
      },
    };
  }
  const outbox: Mail[] = [];
  return {
    outbox,
    send: async (mail) => {
      outbox.push(mail);
      if (outbox.length > 50) outbox.shift();
      log.info(
        { to: mail.to, subject: mail.subject },
        `email not sent (log transport):\n${mail.text}`,
      );
    },
  };
}
