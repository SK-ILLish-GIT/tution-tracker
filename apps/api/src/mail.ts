import type { FastifyBaseLogger } from 'fastify';
import nodemailer from 'nodemailer';
import type { Config } from './config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
  /** Mail "sent" by the log transport, newest last. Only set for that transport, for tests and local use. */
  outbox?: Mail[];
}

/**
 * `log` writes the email to the server log instead of sending it (local development, where the
 * reset link is read from the log). `smtp` sends through the SMTP_URL account.
 */
export function createMailer(config: Config, log: FastifyBaseLogger): Mailer {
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
