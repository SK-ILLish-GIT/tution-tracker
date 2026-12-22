import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, withTenant } from '../db/pool.js';
import { badRequest } from '../errors.js';
import { adminOnly, approvedOnly, staffOnly, tenantGuard } from '../guards.js';
import { newJoinCode } from '../people.js';

interface Row {
  name: string;
  subject: string | null;
  contact_phone: string | null;
  invoice_due_day: number;
  edit_window_days: number;
  low_attendance_pct: number;
  serious_attendance_pct: number;
  join_code: string;
  join_requires_approval: boolean;
}

const COLUMNS = `name, subject, contact_phone, invoice_due_day, edit_window_days,
                 low_attendance_pct, serious_attendance_pct, join_code, join_requires_approval`;

const present = (r: Row) => ({
  name: r.name,
  subject: r.subject,
  contactPhone: r.contact_phone,
  invoiceDueDay: r.invoice_due_day,
  editWindowDays: r.edit_window_days,
  lowAttendancePct: r.low_attendance_pct,
  seriousAttendancePct: r.serious_attendance_pct,
  joinCode: r.join_code,
  joinRequiresApproval: r.join_requires_approval,
});

const patchBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    subject: z.string().trim().max(120).nullable(),
    contactPhone: z.string().trim().max(20).nullable(),
    invoiceDueDay: z.number().int().min(1).max(28),
    editWindowDays: z.number().int().min(0).max(60),
    lowAttendancePct: z.number().int().min(0).max(100),
    seriousAttendancePct: z.number().int().min(0).max(100),
    joinRequiresApproval: z.boolean(),
  })
  .partial()
  .strict();

const COLUMN_OF: Record<keyof z.infer<typeof patchBody>, string> = {
  name: 'name',
  subject: 'subject',
  contactPhone: 'contact_phone',
  invoiceDueDay: 'invoice_due_day',
  editWindowDays: 'edit_window_days',
  lowAttendancePct: 'low_attendance_pct',
  seriousAttendancePct: 'serious_attendance_pct',
  joinRequiresApproval: 'join_requires_approval',
};

// The teacher's own workspace settings. Changes apply from now on; invoices already issued keep their due date.
export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  const guard = [tenantGuard, adminOnly];

  // Teachers can read the tuition's numbers (attendance levels and so on) but not the join code.
  app.get('/settings', { preHandler: [tenantGuard, staffOnly] }, async (request) => {
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<Row>(`SELECT ${COLUMNS} FROM institute WHERE id = $1`, [
        request.tenant!.id,
      ]);
      const all = present(rows[0]!);
      if (request.user.role === 'admin') return { settings: all };
      const safe = Object.fromEntries(
        Object.entries(all).filter(([k]) => k !== 'joinCode' && k !== 'joinRequiresApproval'),
      );
      return { settings: safe };
    });
  });

  // A new code stops the old one working, for a tuition whose code was shared too widely.
  app.post(
    '/settings/join-code/reset',
    { preHandler: [tenantGuard, adminOnly, approvedOnly] },
    async (request) => {
      const tenantId = request.tenant!.id;
      return withTenant(app.db.app, tenantId, async (c) => {
        const code = newJoinCode();
        await c.query('UPDATE institute SET join_code = $2 WHERE id = $1', [tenantId, code]);
        await audit(c, {
          instituteId: tenantId,
          actorId: request.user.sub,
          entity: 'institute',
          entityId: tenantId,
          action: 'settings.join_code_reset',
        });
        return { joinCode: code };
      });
    },
  );

  app.patch('/settings', { preHandler: guard }, async (request) => {
    const body = patchBody.parse(request.body);
    const keys = Object.keys(body) as (keyof typeof body)[];
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const { rows: before } = await c.query<Row>(
        `SELECT ${COLUMNS} FROM institute WHERE id = $1 FOR UPDATE`,
        [tenantId],
      );
      const merged = { ...present(before[0]!), ...body };
      if (merged.seriousAttendancePct > merged.lowAttendancePct)
        throw badRequest(
          'INVALID_LEVELS',
          'The serious level cannot be higher than the warning level',
        );
      if (keys.length > 0) {
        const sets = keys.map((k, i) => `${COLUMN_OF[k]} = $${i + 2}`).join(', ');
        await c.query(`UPDATE institute SET ${sets} WHERE id = $1`, [
          tenantId,
          ...keys.map((k) => body[k]),
        ]);
        await audit(c, {
          instituteId: tenantId,
          actorId: request.user.sub,
          entity: 'institute',
          entityId: tenantId,
          action: 'settings.update',
          before: present(before[0]!),
          after: merged,
        });
      }
      return { settings: merged };
    });
  });
}
