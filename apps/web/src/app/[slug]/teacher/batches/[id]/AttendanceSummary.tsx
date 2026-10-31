'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Row {
  studentId: string;
  fullName: string;
  present: number;
  absent: number;
  percentage: number | null;
  low: boolean;
}

// Each active student's attendance in this batch; low attendance is flagged.
export function AttendanceSummary({ batchId }: { batchId: string }) {
  const { slug } = useParams<{ slug: string }>();
  const { request } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [threshold, setThreshold] = useState(75);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    request<{ students: Row[]; lowThreshold: number }>(`/batches/${batchId}/attendance-summary`)
      .then((r) => {
        setRows(r.students);
        setThreshold(r.lowThreshold);
      })
      .catch((err) => setError(describeError(err)));
  }, [request, batchId]);

  if (error) return <p className={styles.error}>{error}</p>;
  if (rows === null || rows.length === 0) return null;

  return (
    <section className={styles.stack} aria-labelledby="summary-heading">
      <div className={styles.row}>
        <h2 id="summary-heading">Attendance</h2>
        <Link href={`/${slug}/teacher/batches/${batchId}/sheet`}>Monthly register</Link>
      </div>
      <p className={styles.hint}>Students below {threshold}% are flagged.</p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Student</th>
              <th>Present</th>
              <th>Absent</th>
              <th>Attendance</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.studentId}>
                <td>{r.fullName}</td>
                <td>{r.present}</td>
                <td>{r.absent}</td>
                <td>
                  {r.percentage === null ? '—' : `${r.percentage}%`}
                  {r.low && <span className={styles.badge}> Low</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
