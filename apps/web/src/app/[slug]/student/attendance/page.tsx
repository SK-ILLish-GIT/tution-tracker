'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatSession } from '@/lib/format';

interface BatchAttendance {
  batchId: string;
  batchName: string;
  held: number;
  present: number;
  absent: number;
  percentage: number | null;
  recent: { sessionId: string; startsAt: string; status: 'present' | 'absent' }[];
}

export default function StudentAttendance() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request, user } = useAuth();
  const [batches, setBatches] = useState<BatchAttendance[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user && user.role !== 'student') {
      router.replace(`/${slug}/teacher`);
      return;
    }
    request<{ batches: BatchAttendance[] }>('/me/attendance')
      .then((r) => setBatches(r.batches))
      .catch((err) => setError(describeError(err)));
  }, [request, user, router, slug]);

  return (
    <>
      <h1>My attendance</h1>
      <FormError message={error} />
      {batches === null ? (
        <p role="status">Loading…</p>
      ) : batches.length === 0 ? (
        <p className={styles.muted}>You are not enrolled in any batch yet.</p>
      ) : (
        <div className={styles.stack}>
          {batches.map((b) => (
            <section key={b.batchId} className={styles.card} aria-labelledby={`h-${b.batchId}`}>
              <div className={styles.row}>
                <h2 id={`h-${b.batchId}`}>{b.batchName}</h2>
                <strong>{b.percentage === null ? '—' : `${b.percentage}%`}</strong>
              </div>
              <p className={styles.muted}>
                {b.held === 0
                  ? 'No classes have been marked yet.'
                  : `Present ${b.present}, absent ${b.absent}, out of ${b.held} classes.`}
              </p>
              {b.recent.length > 0 && (
                <ul className={styles.list} aria-label={`Recent classes in ${b.batchName}`}>
                  {b.recent.map((r) => (
                    <li key={r.sessionId} className={styles.listItem}>
                      <span>{formatSession(r.startsAt)}</span>
                      <span className={styles.badge}>
                        {r.status === 'present' ? 'Present' : 'Absent'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
