'use client';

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
  student: { id: string; fullName: string };
  batch: { id: string; name: string };
}

interface Props {
  batches: { id: string; name: string }[];
  canWrite: boolean;
  refreshKey: number;
  onChanged(): void;
}

const PAGE_SIZE = 20;

function RecordPayment({ invoice, onDone }: { invoice: Invoice; onDone(): void }) {
  const { request } = useAuth();
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formToObject(e.currentTarget);
    const amount = rupeesToPaise(v.amount);
    if (!amount) return setError('Enter the amount received.');
    try {
      await request(`/invoices/${invoice.id}/payments`, {
        body: { amount, method: v.method, reference: v.reference, receivedOn: v.receivedOn },
      });
      onDone();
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
          step="0.01"
          min="0.01"
          required
          defaultValue={paiseToRupees(invoice.remaining)}
          style={{ width: '8rem' }}
        />
      </label>
      <label className={styles.hint}>
        Method
        <select className={styles.input} name="method" defaultValue="cash">
          {['cash', 'upi', 'bank', 'other'].map((m) => (
            <option key={m} value={m}>
              {METHOD_LABEL[m]}
            </option>
          ))}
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

export function InvoiceList({ batches, canWrite, refreshKey, onChanged }: Props) {
  const { request, download } = useAuth();
  const [notice, setNotice] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [batchId, setBatchId] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ invoices: Invoice[]; total: number } | null>(null);
  const [recording, setRecording] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (status) params.set('status', status);
      if (batchId) params.set('batchId', batchId);
      setData(await request(`/invoices?${params}`));
    } catch (err) {
      setError(describeError(err));
    }
  }, [request, status, batchId, page]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function voidInvoice(inv: Invoice) {
    const reason = prompt(
      `Cancel ${inv.student.fullName}'s ${invoiceTitle(inv.kind, inv.period)}? Reason:`,
    );
    if (!reason?.trim()) return;
    setError(null);
    try {
      await request(`/invoices/${inv.id}/void`, { body: { reason: reason.trim() } });
      onChanged();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function remind(inv: Invoice) {
    setError(null);
    setNotice(null);
    try {
      await request(`/invoices/${inv.id}/remind`, { body: {} });
      setNotice(`Reminder sent to ${inv.student.fullName}.`);
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function exportCsv() {
    setError(null);
    try {
      const params = new URLSearchParams({ format: 'csv' });
      if (status) params.set('status', status);
      if (batchId) params.set('batchId', batchId);
      await download(`/invoices?${params}`, 'invoices.csv');
    } catch (err) {
      setError(describeError(err));
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <section className={styles.stack} aria-labelledby="invoices-heading">
      <div className={styles.row}>
        <h2 id="invoices-heading">Invoices</h2>
        <button className={styles.secondary} onClick={exportCsv}>
          Download CSV
        </button>
      </div>
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}
      <div className={styles.inlineForm}>
        <label className={styles.hint}>
          Status
          <select
            className={styles.input}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            <option value="overdue">Overdue</option>
            <option value="due">Due</option>
            <option value="pending_approval">Waiting for approval</option>
            <option value="partially_paid">Part paid</option>
            <option value="paid">Paid</option>
            <option value="void">Cancelled</option>
          </select>
        </label>
        <label className={styles.hint}>
          Batch
          <select
            className={styles.input}
            value={batchId}
            onChange={(e) => {
              setBatchId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <FormError message={error} />

      {data === null ? (
        <p role="status">Loading…</p>
      ) : data.invoices.length === 0 ? (
        <p className={styles.muted}>No invoices match.</p>
      ) : (
        <ul className={styles.list}>
          {data.invoices.map((inv) => {
            const open = inv.status !== 'paid' && inv.status !== 'void';
            return (
              <li key={inv.id} className={styles.listItem}>
                <div>
                  <strong>{inv.student.fullName}</strong>{' '}
                  <span className={inv.status === 'paid' ? styles.badgeOk : styles.badge}>
                    {STATUS_LABEL[inv.status]}
                  </span>{' '}
                  {inv.overdue && <span className={styles.badgeWarn}>Overdue</span>}
                  <div className={styles.muted}>
                    {inv.batch.name} · {invoiceTitle(inv.kind, inv.period)} · due{' '}
                    {formatDate(inv.dueDate)}
                  </div>
                  <div className={styles.hint}>
                    {formatMoney(inv.amountDue)}
                    {inv.paid > 0 ? ` · paid ${formatMoney(inv.paid)}` : ''}
                    {open && inv.paid > 0 ? ` · ${formatMoney(inv.remaining)} left` : ''}
                  </div>
                </div>
                {canWrite && open && (
                  <div className={styles.inlineForm}>
                    <button
                      className={styles.secondary}
                      onClick={() => setRecording(recording === inv.id ? null : inv.id)}
                    >
                      Record payment
                    </button>
                    <button className={styles.secondary} onClick={() => remind(inv)}>
                      Remind
                    </button>
                    {inv.paid === 0 && (
                      <button className={styles.secondary} onClick={() => voidInvoice(inv)}>
                        Cancel invoice
                      </button>
                    )}
                  </div>
                )}
                {recording === inv.id && (
                  <RecordPayment
                    invoice={inv}
                    onDone={() => {
                      setRecording(null);
                      onChanged();
                    }}
                  />
                )}
              </li>
            );
          })}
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
