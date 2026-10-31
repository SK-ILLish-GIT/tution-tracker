'use client';

import { useCallback, useEffect, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { formatDate, formatMoney, monthLabel, paiseToRupees, rupeesToPaise } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

interface Invoice {
  id: string;
  institute: { id: string; name: string; slug: string };
  period: string;
  activeStudents: number;
  slab: { minStudents: number; maxStudents: number | null } | null;
  amount: number;
  paid: number;
  remaining: number;
  status: 'due' | 'paid' | 'void';
  dueDate: string;
  overdue: boolean;
}

const LABEL = { due: 'Due', paid: 'Paid', void: 'Cancelled' } as const;
const PAGE_SIZE = 20;

function PaymentForm({ invoice, onDone }: { invoice: Invoice; onDone(restored: boolean): void }) {
  const request = usePlatformRequest();
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formToObject(e.currentTarget);
    const amount = rupeesToPaise(v.amount);
    if (!amount) return setError('Enter the amount received, in rupees.');
    try {
      const res = await request<{ workspaceRestored: boolean }>(
        `/platform/invoices/${invoice.id}/payments`,
        { body: { amount, method: v.method, reference: v.reference, receivedOn: v.receivedOn } },
      );
      onDone(res.workspaceRestored);
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <form className={styles.inlineForm} style={{ flexBasis: '100%' }} onSubmit={submit}>
      <label className={styles.hint}>
        Received (₹)
        <input
          className={styles.input}
          name="amount"
          type="number"
          min="0.01"
          step="0.01"
          required
          defaultValue={paiseToRupees(invoice.remaining)}
          style={{ width: '8rem' }}
        />
      </label>
      <label className={styles.hint}>
        Method
        <select className={styles.input} name="method" defaultValue="bank">
          <option value="bank">Bank transfer</option>
          <option value="upi">UPI</option>
          <option value="cash">Cash</option>
          <option value="other">Other</option>
        </select>
      </label>
      <Field
        label="Date"
        name="receivedOn"
        type="date"
        defaultValue={new Date().toLocaleDateString('en-CA')}
      />
      <Field label="Reference (optional)" name="reference" />
      <button className={styles.button}>Record payment</button>
      <FormError message={error} />
    </form>
  );
}

export function PlatformInvoices({
  refreshKey,
  onChanged,
}: {
  refreshKey: number;
  onChanged(): void;
}) {
  const request = usePlatformRequest();
  const [status, setStatus] = useState('due');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ invoices: Invoice[]; total: number } | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (status) params.set('status', status);
      setData(await request(`/platform/invoices?${params}`));
    } catch (err) {
      setError(describeError(err));
    }
  }, [request, status, page]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function voidInvoice(inv: Invoice) {
    const reason = prompt(
      `Cancel ${inv.institute.name}'s invoice for ${monthLabel(inv.period)}? Reason:`,
    );
    if (!reason?.trim()) return;
    setError(null);
    try {
      await request(`/platform/invoices/${inv.id}/void`, { body: { reason: reason.trim() } });
      onChanged();
    } catch (err) {
      setError(describeError(err));
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <section className={styles.stack} aria-labelledby="inv-heading">
      <div className={styles.row}>
        <h2 id="inv-heading">Teacher invoices</h2>
        <label className={styles.hint}>
          Show
          <select
            className={styles.input}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="due">Unpaid</option>
            <option value="overdue">Overdue</option>
            <option value="paid">Paid</option>
            <option value="void">Cancelled</option>
            <option value="">All</option>
          </select>
        </label>
      </div>
      <FormError message={error} />
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}

      {data === null ? (
        <p role="status">Loading…</p>
      ) : data.invoices.length === 0 ? (
        <p className={styles.muted}>No invoices here.</p>
      ) : (
        <ul className={styles.list}>
          {data.invoices.map((inv) => (
            <li key={inv.id} className={styles.listItem}>
              <div>
                <strong>{inv.institute.name}</strong>{' '}
                <span className={styles.muted}>{monthLabel(inv.period)}</span>{' '}
                <span className={inv.status === 'paid' ? styles.badgeOk : styles.badge}>
                  {LABEL[inv.status]}
                </span>{' '}
                {inv.overdue && <span className={styles.badgeWarn}>Overdue</span>}
                <div className={styles.hint}>
                  {inv.activeStudents} students
                  {inv.slab
                    ? ` · slab ${inv.slab.minStudents}–${inv.slab.maxStudents ?? 'no limit'}`
                    : ''}{' '}
                  · due {formatDate(inv.dueDate)}
                </div>
              </div>
              <div className={styles.inlineForm}>
                <span>
                  <strong>{formatMoney(inv.amount)}</strong>
                  {inv.paid > 0 && inv.status !== 'paid' && (
                    <span className={styles.hint}> · {formatMoney(inv.remaining)} left</span>
                  )}
                </span>
                {inv.status === 'due' && (
                  <>
                    <button
                      className={styles.secondary}
                      onClick={() => setPaying(paying === inv.id ? null : inv.id)}
                    >
                      Record payment
                    </button>
                    {inv.paid === 0 && (
                      <button className={styles.secondary} onClick={() => voidInvoice(inv)}>
                        Cancel invoice
                      </button>
                    )}
                  </>
                )}
              </div>
              {paying === inv.id && (
                <PaymentForm
                  invoice={inv}
                  onDone={(restored) => {
                    setPaying(null);
                    setNotice(
                      restored
                        ? `Payment recorded. ${inv.institute.name} can make changes again.`
                        : 'Payment recorded.',
                    );
                    onChanged();
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {data && pages > 1 && (
        <div className={styles.row}>
          <button
            className={styles.secondary}
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span className={styles.muted}>
            Page {page} of {pages}
          </span>
          <button
            className={styles.secondary}
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
