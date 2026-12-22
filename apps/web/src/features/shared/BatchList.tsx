'use client';

import { useAuth } from '@/lib/auth';
import Link from 'next/link';
import styles from '@/components/ui.module.css';
import { describeSchedule, formatSession, type ScheduleRule } from '@/lib/format';

export interface BatchSummary {
  id: string;
  name: string;
  location: string | null;
  activeStudents: number;
  schedule: ScheduleRule[];
}

interface Props {
  slug: string;
  batches: BatchSummary[];
  nextClass: Record<string, string | undefined>;
  isTeacher: boolean;
}

export function BatchList({ slug, batches, nextClass, isTeacher }: Props) {
  const { timeZone } = useAuth();
  return (
    <ul className={styles.list}>
      {batches.map((b) => (
        <li key={b.id} className={styles.listItem}>
          <div>
            <strong>
              {isTeacher ? <Link href={`/${slug}/teacher/batches/${b.id}`}>{b.name}</Link> : b.name}
            </strong>
            <div className={styles.muted}>{describeSchedule(b.schedule)}</div>
            {b.location && <div className={styles.hint}>{b.location}</div>}
          </div>
          <div className={styles.hint}>
            {nextClass[b.id]
              ? `Next: ${formatSession(nextClass[b.id]!, timeZone)}`
              : 'No upcoming class'}
            {isTeacher && <div>{b.activeStudents} students</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}
