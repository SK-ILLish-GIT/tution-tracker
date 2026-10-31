import type { FastifyBaseLogger } from 'fastify';
import type { Db } from './db/pool.js';
import {
  generatePlatformInvoices,
  restoreClearedWorkspaces,
  suspendOverdueWorkspaces,
} from './billing.js';
import { applyCredits, generateInvoices, sendFeeReminders } from './fees.js';
import { generateSessions } from './sessions.js';

const HOUR = 60 * 60 * 1000;

/**
 * Keeps the rolling 30-day window of sessions filled for every approved, active workspace.
 * Runs on start and then hourly; idempotent, so extra runs are harmless. A single API instance is
 * assumed (see docs/04-architecture.md); move this to pg-boss before running several.
 */
export function startSessionJob(db: Db, log: FastifyBaseLogger): () => void {
  const run = async () => {
    try {
      const created = await generateSessions(db.platform);
      if (created > 0) log.info({ created }, 'generated sessions');
    } catch (err) {
      log.error(err, 'session generation failed');
    }
    // Month-end rollover: issue the new month's invoices, then spend any advance credit on them.
    try {
      const invoices = await generateInvoices(db.platform);
      const credit = await applyCredits(db.platform);
      if (invoices > 0 || credit > 0) log.info({ invoices, credit }, 'generated invoices');
    } catch (err) {
      log.error(err, 'invoice generation failed');
    }
    // Bill the institutes for the months that ended, make long-unpaid workspaces read-only, and
    // lift that again for the ones that have caught up.
    try {
      const billed = await generatePlatformInvoices(db.platform);
      const suspended = await suspendOverdueWorkspaces(db.platform);
      const restored = await restoreClearedWorkspaces(db.platform);
      if (billed.created > 0 || suspended.length > 0 || restored.length > 0) {
        log.info(
          { invoices: billed.created, suspended: suspended.length, restored: restored.length },
          'platform billing',
        );
      }
    } catch (err) {
      log.error(err, 'platform billing failed');
    }
    try {
      const reminders = await sendFeeReminders(db.platform);
      if (reminders > 0) log.info({ reminders }, 'sent fee reminders');
    } catch (err) {
      log.error(err, 'fee reminders failed');
    }
  };
  void run();
  const timer = setInterval(run, HOUR);
  return () => clearInterval(timer);
}
