'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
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
  STATUS_LABEL,
} from '@/lib/format';

interface Invoice {
  id: string;
  kind: string;
  period: string | null;
  amountDue: number;
  paid: number;
  remaining: number;
  dueDate: string;
  status: string;
  overdue: boolean;
  batch: { name: string };
  pendingClaim: { id: string; claimedAmount: number; method: string } | null;
  lastRejection: { reason: string | null } | null;
  payments: { id: string; amount: number; method: string; receiptNo: string }[];
}

interface Summary {
  outstanding: number;
  overdue: number;
  credit: number;
}

const today = () => new Date().toLocaleDateString('en-CA');

function ClaimForm({ invoice, onDone }: { invoice: Invoice; onDone(): void }) {
  const { request } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formToObject(e.currentTarget);
    const amount = rupeesToPaise(v.amount);
    if (!amount) return setError('Enter the amount you paid, in rupees.');
    setBusy(true);
    setError(null);
    try {
      await request(`/invoices/${invoice.id}/claims`, {
        body: { amount, method: v.method, reference: v.reference, note: v.note, paidOn: v.paidOn },
      });
      onDone();
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} style={{ flexBasis: '100%' }}>
      <Field
        label="Amount you paid (₹)"
        name="amount"
        type="number"
        step="0.01"
        min="0.01"
        required
        defaultValue={paiseToRupees(invoice.remaining)}
        hint="Paying more than this invoice? The extra is kept for your next fees."
      />
      <label className={styles.label}>
        How you paid
        <select className={styles.input} name="method" defaultValue="upi">
          {['upi', 'cash', 'bank', 'other'].map((m) => (
            <option key={m} value={m}>
              {METHOD_LABEL[m]}
            </option>
          ))}
        </select>
      </label>
      <Field label="Date paid" name="paidOn" type="date" required defaultValue={today()} />
      <Field
        label="Reference (optional)"
        name="reference"
        hint="UPI or bank transaction ID, if you have one"
      />
      <Field label="Note (optional)" name="note" />
      <FormError message={error} />
      <button className={styles.button} disabled={busy}>
        {busy ? 'Sending…' : 'Send to my teacher'}
      </button>
    </form>
  );
}

export function StudentFees() {
  const { slug } = useParams<{ slug: string }>();
  const { request } = useAuth();
  const [data, setData] = useState<{ invoices: Invoice[]; summary: Summary } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await request('/me/invoices'));
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  async function withdraw(claimId: string) {
    setError(null);
    try {
      await request(`/claims/${claimId}/withdraw`, { body: {} });
      setNotice('Your payment request was withdrawn.');
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <>
      <h1>My fees</h1>
      <FormError message={error} />
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}

      {data && (
        <div className={styles.grid}>
          <div className={styles.statTile}>
            <div className={styles.hint}>To pay</div>
            <div className={styles.statValue}>{formatMoney(data.summary.outstanding)}</div>
          </div>
          <div className={styles.statTile}>
            <div className={styles.hint}>Overdue</div>
            <div className={styles.statValue}>{formatMoney(data.summary.overdue)}</div>
          </div>
          {data.summary.credit > 0 && (
            <div className={styles.statTile}>
              <div className={styles.hint}>Advance credit</div>
              <div className={styles.statValue}>{formatMoney(data.summary.credit)}</div>
            </div>
          )}
        </div>
      )}

      <section className={styles.stack} aria-labelledby="invoices-heading">
        <h2 id="invoices-heading">Invoices</h2>
        {data === null ? (
          <p role="status">Loading…</p>
        ) : data.invoices.length === 0 ? (
          <p className={styles.muted}>No fees yet. They appear once you are in a batch.</p>
        ) : (
          <ul className={styles.list}>
            {data.invoices.map((inv) => {
              const canPay =
                (inv.status === 'due' || inv.status === 'partially_paid') && !inv.pendingClaim;
              return (
                <li key={inv.id} className={styles.listItem}>
                  <div>
                    <strong>{invoiceTitle(inv.kind, inv.period)}</strong>{' '}
                    <span className={inv.status === 'paid' ? styles.badgeOk : styles.badge}>
                      {STATUS_LABEL[inv.status]}
                    </span>{' '}
                    {inv.overdue && <span className={styles.badgeWarn}>Overdue</span>}
                    <div className={styles.muted}>
                      {inv.batch.name} · due {formatDate(inv.dueDate)}
                    </div>
                    <div className={styles.hint}>
                      {formatMoney(inv.amountDue)}
                      {inv.paid > 0 && inv.status !== 'paid'
                        ? ` · paid ${formatMoney(inv.paid)}, ${formatMoney(inv.remaining)} left`
                        : ''}
                    </div>
                  </div>

                  {canPay && (
                    <button
                      className={styles.button}
                      onClick={() => setOpen(open === inv.id ? null : inv.id)}
                    >
                      {open === inv.id ? 'Close' : 'I paid'}
                    </button>
                  )}

                  {inv.pendingClaim && (
                    <div style={{ flexBasis: '100%' }} role="status">
                      <p className={styles.banner}>
                        Waiting for your teacher to confirm{' '}
                        {formatMoney(inv.pendingClaim.claimedAmount)} (
                        {METHOD_LABEL[inv.pendingClaim.method]}).
                      </p>
                      <button
                        className={styles.secondary}
                        onClick={() => withdraw(inv.pendingClaim!.id)}
                      >
                        Withdraw request
                      </button>
                    </div>
                  )}

                  {inv.lastRejection && !inv.pendingClaim && (
                    <p className={styles.error} style={{ flexBasis: '100%' }}>
                      Your last payment request was not accepted
                      {inv.lastRejection.reason ? `: ${inv.lastRejection.reason}` : '.'}
                    </p>
                  )}

                  {inv.payments.length > 0 && (
                    <ul className={styles.list} style={{ flexBasis: '100%' }} aria-label="Payments">
                      {inv.payments.map((p) => (
                        <li key={p.id} className={styles.hint}>
                          {formatMoney(p.amount)} by {METHOD_LABEL[p.method]} ·{' '}
                          <Link href={`/${slug}/student/receipts/${p.id}`}>Receipt {p.receiptNo}</Link>
                        </li>
                      ))}
                    </ul>
                  )}

                  {open === inv.id && canPay && (
                    <ClaimForm
                      invoice={inv}
                      onDone={() => {
                        setOpen(null);
                        setNotice('Sent. Your teacher will confirm it.');
                        void load();
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
