'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Sheet {
  batchName: string;
  sessions: { id: string; day: string; time: string }[];
  students: {
    enrollmentId: string;
    fullName: string;
    marks: ('present' | 'absent' | null)[];
    present: number;
    absent: number;
    percentage: number | null;
  }[];
}

// The monthly register for one batch: students down, class dates across.
export default function AttendanceSheetPage() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const { request, download, user } = useAuth();
  const [month, setMonth] = useState(() => new Date().toLocaleDateString('en-CA').slice(0, 7));
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user && user.role !== 'teacher') {
      router.replace(`/${slug}/teacher`);
      return;
    }
    setSheet(null);
    request<Sheet>(`/reports/attendance-sheet?batchId=${id}&month=${month}`)
      .then(setSheet)
      .catch((err) => setError(describeError(err)));
  }, [request, id, month, user, router, slug]);

  async function save() {
    setError(null);
    try {
      await download(
        `/reports/attendance-sheet?batchId=${id}&month=${month}&format=csv`,
        `attendance-${month}.csv`,
      );
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <>
      <p>
        <Link href={`/${slug}/teacher/batches/${id}`}>← {sheet?.batchName ?? 'Batch'}</Link>
      </p>
      <div className={styles.row}>
        <h1>Attendance sheet</h1>
        <span className={styles.inlineForm}>
          <label className={styles.hint}>
            Month
            <input
              className={styles.input}
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
          </label>
          <button className={styles.secondary} onClick={save}>
            Download CSV
          </button>
        </span>
      </div>
      <FormError message={error} />

      {sheet === null ? (
        <p role="status">Loading…</p>
      ) : sheet.sessions.length === 0 ? (
        <p className={styles.muted}>No classes were marked in this month.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Student</th>
                {sheet.sessions.map((s) => (
                  <th key={s.id} scope="col" title={s.time}>
                    {s.day.slice(8)}
                  </th>
                ))}
                <th>P</th>
                <th>A</th>
                <th>%</th>
              </tr>
            </thead>
            <tbody>
              {sheet.students.map((s) => (
                <tr key={s.enrollmentId}>
                  <td>{s.fullName}</td>
                  {s.marks.map((m, i) => (
                    <td key={i} aria-label={m ?? 'not marked'}>
                      {m === 'present' ? 'P' : m === 'absent' ? 'A' : '–'}
                    </td>
                  ))}
                  <td>{s.present}</td>
                  <td>{s.absent}</td>
                  <td>{s.percentage === null ? '—' : `${s.percentage}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
