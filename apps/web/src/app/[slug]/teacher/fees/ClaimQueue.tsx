'use client';

import { useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  formatDate,
  formatMoney,
  invoiceTitle,
  METHOD_LABEL,
  paiseToRupees,
  rupeesToPaise,
} from '@/lib/format';

export interface Claim {
  id: string;
  claimedAmount: number;
  method: string;
  reference: string | null;
  note: string | null;
  paidOn: string;
  student: { id: string; fullName: string };
  batchName: string;
  invoice: { kind: string; period: string | null; amountDue: number; remaining: number };
}

interface Props {
  claims: Claim[];
  canWrite: boolean;
  onChanged(): void;
}

function ClaimRow({
  claim,
  canWrite,
  onChanged,
}: {
  claim: Claim;
  canWrite: boolean;
  onChanged(): void;
}) {
  const { request } = useAuth();
  const [rejecting, setRejecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function accept(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const amount = rupeesToPaise(formToObject(e.currentTarget).amount);
    if (!amount) return setError('Enter the amount you received.');
    setBusy(true);
    setError(null);
    try {
      await request(`/claims/${claim.id}/accept`, { body: { amount } });
      onChanged();
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  async function reject(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = formToObject(e.currentTarget).reason;
    setBusy(true);
    setError(null);
    try {
      await request(`/claims/${claim.id}/reject`, { body: { reason } });
      onChanged();
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <li className={styles.listItem}>
      <div>
        <strong>{claim.student.fullName}</strong>{' '}
        <span className={styles.muted}>
          {claim.batchName} · {invoiceTitle(claim.invoice.kind, claim.invoice.period)}
        </span>
        <div>
          Says they paid <strong>{formatMoney(claim.claimedAmount)}</strong> by{' '}
          {METHOD_LABEL[claim.method]} on {formatDate(claim.paidOn)}
        </div>
        <div className={styles.hint}>
          {formatMoney(claim.invoice.remaining)} is still due on this invoice
          {claim.reference ? ` · ref ${claim.reference}` : ''}
          {claim.note ? ` · “${claim.note}”` : ''}
        </div>
      </div>

      {canWrite && !rejecting && (
        <form className={styles.inlineForm} onSubmit={accept}>
          <label className={styles.hint}>
            You received (₹)
            <input
              className={styles.input}
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              defaultValue={paiseToRupees(claim.claimedAmount)}
              style={{ width: '8rem' }}
            />
          </label>
          <button className={styles.button} disabled={busy}>
            Accept
          </button>
          <button type="button" className={styles.secondary} onClick={() => setRejecting(true)}>
            Reject
          </button>
        </form>
      )}

      {canWrite && rejecting && (
        <form className={styles.inlineForm} onSubmit={reject}>
          <Field label="Reason (the student will see this)" name="reason" required />
          <button className={styles.button} disabled={busy}>
            Reject request
          </button>
          <button type="button" className={styles.secondary} onClick={() => setRejecting(false)}>
            Back
          </button>
        </form>
      )}
      <div style={{ flexBasis: '100%' }}>
        <FormError message={error} />
      </div>
    </li>
  );
}

export function ClaimQueue({ claims, canWrite, onChanged }: Props) {
  return (
    <section className={styles.stack} aria-labelledby="queue-heading">
      <h2 id="queue-heading">Waiting for your approval ({claims.length})</h2>
      {claims.length === 0 ? (
        <p className={styles.muted}>No payments are waiting.</p>
      ) : (
        <ul className={styles.list}>
          {claims.map((c) => (
            <ClaimRow key={c.id} claim={c} canWrite={canWrite} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </section>
  );
}
