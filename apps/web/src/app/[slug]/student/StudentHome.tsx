'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { BatchList } from '@/features/shared/BatchList';
import { useBatches } from '@/features/shared/useBatches';

interface TodayClass {
  id: string;
  batchName: string;
  startsAt: string;
  status: string;
  checkinOpen: boolean;
  myStatus: 'present' | 'absent' | null;
  myConfirmed: boolean | null;
}

interface BatchAttendance {
  batchId: string;
  batchName: string;
  held: number;
  present: number;
  percentage: number | null;
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

function CheckIn({ sessionId, onDone }: { sessionId: string; onDone(): void }) {
  const { request } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '').trim();
    setBusy(true);
    setError(null);
    try {
      await request(`/sessions/${sessionId}/checkin`, { body: { code } });
      onDone();
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ flexBasis: '100%' }}>
      <label className={styles.label} htmlFor={`code-${sessionId}`}>
        Enter the 6-digit code your teacher is showing
      </label>
      <div className={styles.inlineForm}>
        <input
          id={`code-${sessionId}`}
          name="code"
          className={`${styles.input} ${styles.codeInput}`}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
        />
        <button className={styles.button} disabled={busy}>
          {busy ? 'Checking…' : 'Check in'}
        </button>
      </div>
      <FormError message={error} />
    </form>
  );
}

export function StudentHome({ name }: { name: string }) {
  const { request } = useAuth();
  const { slug } = useParams<{ slug: string }>();
  const { batches, nextClass, error: batchError } = useBatches();
  const [today, setToday] = useState<TodayClass[] | null>(null);
  const [attendance, setAttendance] = useState<BatchAttendance[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fees, setFees] = useState<{ outstanding: number; overdue: number } | null>(null);
  const [notices, setNotices] = useState<{ id: string; title: string; body: string }[]>([]);

  useEffect(() => {
    request<{ notices: typeof notices }>('/notices?pageSize=3')
      .then((r) => setNotices(r.notices))
      .catch(() => undefined);
  }, [request]);

  const load = useCallback(async () => {
    try {
      const [t, a, f] = await Promise.all([
        request<{ today: TodayClass[] }>('/sessions/today'),
        request<{ batches: BatchAttendance[] }>('/me/attendance'),
        request<{ summary: { outstanding: number; overdue: number } }>('/me/invoices'),
      ]);
      setToday(t.today);
      setAttendance(a.batches);
      setFees(f.summary);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <h1>Hello, {name}</h1>
      <FormError message={error ?? batchError} />

      <section className={styles.stack} aria-labelledby="today-heading">
        <h2 id="today-heading">Today’s classes</h2>
        {today === null ? (
          <p role="status">Loading…</p>
        ) : today.length === 0 ? (
          <p className={styles.muted}>No classes today.</p>
        ) : (
          <ul className={styles.list}>
            {today.map((s) => (
              <li key={s.id} className={styles.listItem}>
                <div>
                  <strong>{s.batchName}</strong> · {time(s.startsAt)}{' '}
                  {s.status === 'cancelled' && <span className={styles.badge}>Cancelled</span>}
                </div>
                <div className={styles.hint} role="status">
                  {s.myStatus === 'present' && s.myConfirmed === false
                    ? 'Checked in. Waiting for your teacher to confirm.'
                    : s.myStatus === 'present'
                      ? 'You were present'
                      : s.myStatus === 'absent'
                        ? 'You were marked absent'
                        : ''}
                </div>
                {s.checkinOpen && s.myStatus === null && s.status !== 'cancelled' && (
                  <CheckIn sessionId={s.id} onDone={() => void load()} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.stack} aria-labelledby="attendance-heading">
        <div className={styles.row}>
          <h2 id="attendance-heading">Your attendance</h2>
          <Link href={`/${slug}/student/attendance`}>See details</Link>
        </div>
        {attendance === null ? (
          <p role="status">Loading…</p>
        ) : attendance.length === 0 ? (
          <p className={styles.muted}>Nothing yet.</p>
        ) : (
          <div className={styles.grid}>
            {attendance.map((b) => (
              <div key={b.batchId} className={styles.card}>
                <strong>{b.batchName}</strong>
                <div style={{ fontSize: '1.75rem', fontWeight: 700 }}>
                  {b.percentage === null ? '—' : `${b.percentage}%`}
                </div>
                <div className={styles.hint}>
                  {b.held === 0 ? 'No classes marked yet' : `${b.present} of ${b.held} classes`}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {notices.length > 0 && (
        <section className={styles.stack} aria-labelledby="notices-heading">
          <div className={styles.row}>
            <h2 id="notices-heading">Notices</h2>
            <Link href={`/${slug}/student/notices`}>See all</Link>
          </div>
          <ul className={styles.list}>
            {notices.map((n) => (
              <li key={n.id} className={styles.listItem}>
                <div>
                  <strong>{n.title}</strong>
                  <div className={styles.muted}>
                    {n.body.length > 120 ? `${n.body.slice(0, 117)}…` : n.body}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.stack} aria-labelledby="batches-heading">
        <h2 id="batches-heading">Your batches</h2>
        {batches === null ? (
          <p role="status">Loading…</p>
        ) : batches.length === 0 ? (
          <p className={styles.muted}>
            You are not enrolled in any batch yet. Your teacher will add you.
          </p>
        ) : (
          <BatchList slug={slug} batches={batches} nextClass={nextClass} isTeacher={false} />
        )}
      </section>

      <section className={styles.stack} aria-labelledby="fees-heading">
        <div className={styles.row}>
          <h2 id="fees-heading">Fees</h2>
          <Link href={`/${slug}/student/fees`}>
            {fees && fees.outstanding > 0 ? 'Pay or see details' : 'See details'}
          </Link>
        </div>
        {fees && (
          <p>
            {fees.outstanding === 0 ? (
              'You have nothing to pay right now.'
            ) : (
              <>
                You have <strong>{formatMoney(fees.outstanding)}</strong> to pay
                {fees.overdue > 0 && <>, of which {formatMoney(fees.overdue)} is overdue</>}.
              </>
            )}
          </p>
        )}
      </section>
    </>
  );
}
