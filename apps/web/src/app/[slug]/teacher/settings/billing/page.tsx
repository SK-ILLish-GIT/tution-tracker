'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatMoney, monthLabel } from '@/lib/format';

interface Billing {
  billingStartsOn: string;
  thisMonth: {
    activeStudents: number;
    slab: { minStudents: number; maxStudents: number | null } | null;
    estimatedAmount: number | null;
    customPrice: number | null;
    billed: boolean;
  };
  invoices: {
    period: string;
    activeStudents: number;
    amount: number;
    status: 'due' | 'paid' | 'void';
    dueDate: string;
    overdue: boolean;
  }[];
  readOnly: { reason: 'manual' | 'overdue' } | null;
}

const LABEL = { due: 'Due', paid: 'Paid', void: 'Cancelled' } as const;

// What the teacher pays the platform: the slab for this month so far, and past invoices.
export default function BillingPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request, user } = useAuth();
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user && user.role !== 'teacher') {
      router.replace(`/${slug}/student`);
      return;
    }
    request<Billing>('/institute/billing')
      .then(setData)
      .catch((err) => setError(describeError(err)));
  }, [request, user, router, slug]);

  const m = data?.thisMonth;

  return (
    <>
      <h1>Billing</h1>
      <FormError message={error} />

      {data?.readOnly && (
        <p className={styles.banner} role="status">
          {data.readOnly.reason === 'overdue'
            ? 'Your workspace is read-only because a platform invoice is more than 30 days overdue. Once it is paid, you can make changes again.'
            : 'Your workspace was made read-only by the platform team. Please contact support.'}
        </p>
      )}

      {data && m && (
        <section className={styles.card} aria-labelledby="month-heading">
          <h2 id="month-heading">This month so far</h2>
          <p>
            <strong>{m.activeStudents}</strong> student{m.activeStudents === 1 ? '' : 's'} enrolled
            at your busiest point
            {m.slab && (
              <>
                , in the {m.slab.minStudents}–{m.slab.maxStudents ?? 'no limit'} slab
              </>
            )}
            .
          </p>
          <p>
            {m.estimatedAmount === null ? (
              'Your slab has no list price yet. The platform team will agree one with you.'
            ) : m.billed ? (
              <>
                If the month ended now you would be billed{' '}
                <strong>{formatMoney(m.estimatedAmount)}</strong>
                {m.customPrice !== null ? ' (your agreed price)' : ''}.
              </>
            ) : (
              <>
                This is your first month, so it is <strong>free</strong>. Billing starts on{' '}
                {formatDate(data.billingStartsOn)}.
              </>
            )}
          </p>
          <p className={styles.hint}>
            You are billed after each month ends, using the most students you had enrolled at once
            that month.
          </p>
        </section>
      )}

      <section className={styles.stack} aria-labelledby="invoices-heading">
        <h2 id="invoices-heading">Invoices</h2>
        {data === null ? (
          <p role="status">Loading…</p>
        ) : data.invoices.length === 0 ? (
          <p className={styles.muted}>No invoices yet.</p>
        ) : (
          <ul className={styles.list}>
            {data.invoices.map((inv) => (
              <li key={inv.period} className={styles.listItem}>
                <div>
                  <strong>{monthLabel(inv.period)}</strong>{' '}
                  <span className={inv.status === 'paid' ? styles.badgeOk : styles.badge}>
                    {LABEL[inv.status]}
                  </span>{' '}
                  {inv.overdue && <span className={styles.badgeWarn}>Overdue</span>}
                  <div className={styles.hint}>
                    {inv.activeStudents} students · due {formatDate(inv.dueDate)}
                  </div>
                </div>
                <strong>{formatMoney(inv.amount)}</strong>
              </li>
            ))}
          </ul>
        )}
        <p className={styles.hint}>
          To pay an invoice, pay the platform team directly. They record the payment and the invoice
          shows as Paid.
        </p>
      </section>
    </>
  );
}
