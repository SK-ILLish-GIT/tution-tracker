'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney, formatSession } from '@/lib/format';
import { BatchList } from '@/features/shared/BatchList';
import { useBatches } from '@/features/shared/useBatches';

interface TodayClass {
  id: string;
  batchName: string;
  startsAt: string;
  status: string;
  checkinOpen: boolean;
  present: number;
  absent: number;
  awaitingApproval: number;
  enrolled: number;
}

interface Unmarked {
  id: string;
  batchName: string;
  startsAt: string;
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

export function TeacherHome({ name }: { name: string }) {
  const { slug } = useParams<{ slug: string }>();
  const { request } = useAuth();
  const { batches, nextClass, error: batchError } = useBatches();
  const [today, setToday] = useState<TodayClass[] | null>(null);
  const [unmarked, setUnmarked] = useState<Unmarked[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fees, setFees] = useState<{
    outstanding: number;
    collectedThisMonth: number;
    pendingClaims: number;
  } | null>(null);

  const [lowAttendance, setLowAttendance] = useState<
    {
      studentId: string;
      batchId: string;
      fullName: string;
      batchName: string;
      present: number;
      absent: number;
      percentage: number;
    }[]
  >([]);

  useEffect(() => {
    request<{ students: typeof lowAttendance }>('/reports/low-attendance')
      .then((r) => setLowAttendance(r.students.slice(0, 8)))
      .catch((err) => setError(describeError(err)));
  }, [request]);

  useEffect(() => {
    request<NonNullable<typeof fees>>('/reports/fees/summary')
      .then(setFees)
      .catch((err) => setError(describeError(err)));
  }, [request]);

  useEffect(() => {
    request<{ today: TodayClass[]; unmarked?: Unmarked[] }>('/sessions/today')
      .then((r) => {
        setToday(r.today);
        setUnmarked(r.unmarked ?? []);
      })
      .catch((err) => setError(describeError(err)));
  }, [request]);

  return (
    <>
      <h1>Hello, {name}</h1>
      <FormError message={error ?? batchError} />

      <section className={styles.stack} aria-labelledby="today-heading">
        <h2 id="today-heading">Today</h2>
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
                  {s.status === 'held' && <span className={styles.badge}>Marked</span>}
                  {s.checkinOpen && <span className={styles.badge}>Check-in open</span>}
                  <div className={styles.hint}>
                    {s.present} present · {s.absent} absent · {s.enrolled} enrolled
                    {s.awaitingApproval > 0 ? ` · ${s.awaitingApproval} awaiting approval` : ''}
                  </div>
                </div>
                {s.status !== 'cancelled' && (
                  <Link className={styles.secondary} href={`/${slug}/teacher/sessions/${s.id}`}>
                    {s.status === 'held' ? 'Review' : 'Take attendance'}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {unmarked.length > 0 && (
        <section className={styles.stack} aria-labelledby="unmarked-heading">
          <h2 id="unmarked-heading">Not marked yet</h2>
          <ul className={styles.list}>
            {unmarked.map((u) => (
              <li key={u.id} className={styles.listItem}>
                <span>
                  {u.batchName} · {formatSession(u.startsAt)}
                </span>
                <Link className={styles.secondary} href={`/${slug}/teacher/sessions/${u.id}`}>
                  Mark now
                </Link>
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
            No batches yet. <Link href={`/${slug}/teacher/batches`}>Create your first batch</Link>.
          </p>
        ) : (
          <BatchList slug={slug} batches={batches} nextClass={nextClass} isTeacher />
        )}
      </section>

      {lowAttendance.length > 0 && (
        <section className={styles.stack} aria-labelledby="low-heading">
          <h2 id="low-heading">Low attendance</h2>
          <ul className={styles.list}>
            {lowAttendance.map((s) => (
              <li key={`${s.studentId}-${s.batchId}`} className={styles.listItem}>
                <span>
                  <strong>{s.fullName}</strong> <span className={styles.muted}>{s.batchName}</span>
                </span>
                <span className={styles.badgeWarn}>
                  {s.percentage}% ({s.present} of {s.present + s.absent})
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.stack} aria-labelledby="fees-heading">
        <div className={styles.row}>
          <h2 id="fees-heading">Fees</h2>
          <Link href={`/${slug}/teacher/fees`}>
            {fees && fees.pendingClaims > 0
              ? `${fees.pendingClaims} waiting for approval`
              : 'Open fees'}
          </Link>
        </div>
        {fees && (
          <div className={styles.grid}>
            <div className={styles.statTile}>
              <div className={styles.hint}>Still to collect</div>
              <div className={styles.statValue}>{formatMoney(fees.outstanding)}</div>
            </div>
            <div className={styles.statTile}>
              <div className={styles.hint}>Collected this month</div>
              <div className={styles.statValue}>{formatMoney(fees.collectedThisMonth)}</div>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
