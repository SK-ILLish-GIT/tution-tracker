'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Field, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { useAuth } from '@/lib/auth';
import { formatMoney, rupeesToPaise } from '@/lib/format';

export interface Enrollment {
  id: string;
  feeOverride: number | null;
  discountAmount: number | null;
  feeNote: string | null;
  effectiveMonthlyFee: number;
  dueAmount?: number;
  paymentWaiting?: boolean;
  attendancePct?: number | null;
  student: { id: string; fullName: string; email: string; phone: string | null };
}

interface Props {
  enrollment: Enrollment;
  otherBatches: { id: string; name: string }[];
  canWrite: boolean;
  run(action: () => Promise<void>, success?: string): Promise<void>;
}

type Panel = 'fee' | 'transfer' | null;

export function EnrollmentRow({ enrollment: e, otherBatches, canWrite, run }: Props) {
  const { request } = useAuth();
  const { slug } = useParams<{ slug: string }>();
  const [panel, setPanel] = useState<Panel>(null);
  const [mode, setMode] = useState<'batch' | 'discount' | 'custom'>(
    e.feeOverride != null ? 'custom' : e.discountAmount != null ? 'discount' : 'batch',
  );

  async function saveFee(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const v = formToObject(ev.currentTarget);
    const amount = rupeesToPaise(v.amount);
    const body =
      mode === 'batch'
        ? { feeOverride: null, discountAmount: null, feeNote: v.feeNote ?? null }
        : mode === 'discount'
          ? { feeOverride: null, discountAmount: amount ?? 0, feeNote: v.feeNote ?? null }
          : { feeOverride: amount ?? 0, discountAmount: null, feeNote: v.feeNote ?? null };
    await run(async () => {
      await request(`/enrollments/${e.id}`, { method: 'PATCH', body });
      setPanel(null);
    }, `Fee updated for ${e.student.fullName}.`);
  }

  async function transfer(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const v = formToObject(ev.currentTarget);
    if (!v.toBatchId) return;
    await run(async () => {
      await request(`/enrollments/${e.id}/transfer`, { body: { toBatchId: v.toBatchId } });
      setPanel(null);
    }, `${e.student.fullName} moved. Their fee terms were not copied; set them in the new batch if needed.`);
  }

  async function withdraw() {
    if (!confirm(`Withdraw ${e.student.fullName} from this batch? Their history is kept.`)) return;
    await run(async () => {
      await request(`/enrollments/${e.id}/withdraw`, { body: {} });
    }, `${e.student.fullName} withdrawn.`);
  }

  const fee =
    e.feeOverride != null
      ? `${formatMoney(e.effectiveMonthlyFee)} (custom)`
      : e.discountAmount != null
        ? `${formatMoney(e.effectiveMonthlyFee)} (${formatMoney(e.discountAmount)} off)`
        : formatMoney(e.effectiveMonthlyFee);

  return (
    <li className={styles.listItem}>
      <div>
        <strong>
          <Link href={`/${slug}/teacher/students/${e.student.id}`}>{e.student.fullName}</Link>
        </strong>
        <div className={styles.muted}>
          {e.student.email}
          {e.student.phone ? ` · ${e.student.phone}` : ''}
        </div>
        <div className={styles.hint}>
          {fee} / month{e.feeNote ? ` · ${e.feeNote}` : ''}
        </div>
      </div>
      {canWrite && (
        <div className={styles.inlineForm}>
          <button
            className={styles.secondary}
            onClick={() => setPanel(panel === 'fee' ? null : 'fee')}
          >
            Fee
          </button>
          <button
            className={styles.secondary}
            onClick={() => setPanel(panel === 'transfer' ? null : 'transfer')}
            disabled={otherBatches.length === 0}
          >
            Move
          </button>
          <button className={styles.secondary} onClick={withdraw}>
            Withdraw
          </button>
        </div>
      )}

      {panel === 'fee' && (
        <form className={styles.form} onSubmit={saveFee} style={{ flexBasis: '100%' }}>
          <label className={styles.label}>
            Fee for this student
            <select
              className={styles.input}
              value={mode}
              onChange={(ev) => setMode(ev.target.value as typeof mode)}
            >
              <option value="batch">Same as the batch fee</option>
              <option value="discount">Batch fee minus a fixed discount</option>
              <option value="custom">A custom monthly fee</option>
            </select>
          </label>
          {mode !== 'batch' && (
            <Field
              label={mode === 'discount' ? 'Discount per month (₹)' : 'Monthly fee (₹)'}
              name="amount"
              type="number"
              step="0.01"
              min="0"
              required
              defaultValue={String(
                ((mode === 'custom' ? e.feeOverride : e.discountAmount) ?? 0) / 100,
              )}
            />
          )}
          <Field label="Note (optional)" name="feeNote" defaultValue={e.feeNote ?? ''} />
          <button className={styles.button}>Save fee</button>
        </form>
      )}

      {panel === 'transfer' && (
        <form className={styles.form} onSubmit={transfer} style={{ flexBasis: '100%' }}>
          <label className={styles.label}>
            Move to batch
            <select className={styles.input} name="toBatchId" required defaultValue="">
              <option value="" disabled>
                Choose a batch
              </option>
              {otherBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <button className={styles.button}>Move student</button>
        </form>
      )}
    </li>
  );
}
