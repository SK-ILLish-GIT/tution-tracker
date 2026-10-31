'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatSession } from '@/lib/format';

export interface SessionItem {
  id: string;
  startsAt: string;
  status: string;
  cancelReason: string | null;
  isExtra: boolean;
}

interface Props {
  slug: string;
  batchId: string;
  sessions: SessionItem[];
  canWrite: boolean;
  onChanged(): void;
}

// Upcoming classes for a batch: open one to take attendance, cancel it, or add an extra class.
export function SessionsPanel({ slug, batchId, sessions, canWrite, onChanged }: Props) {
  const { request } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  async function cancel(s: SessionItem) {
    const reason = prompt(`Cancel the class on ${formatSession(s.startsAt)}? Optional reason:`);
    if (reason === null) return;
    setError(null);
    try {
      await request(`/sessions/${s.id}/cancel`, { body: { reason: reason.trim() || undefined } });
      onChanged();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function addExtra(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formToObject(e.currentTarget);
    setError(null);
    try {
      // The browser's local time is the teacher's time; the API stores it as an exact instant.
      const startsAt = new Date(`${v.date}T${v.time}`).toISOString();
      await request(`/batches/${batchId}/sessions`, {
        body: { startsAt, durationMin: Number(v.durationMin) },
      });
      setAdding(false);
      onChanged();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <section className={styles.stack} aria-labelledby="sessions-heading">
      <div className={styles.row}>
        <h2 id="sessions-heading">Upcoming classes</h2>
        {canWrite && (
          <button className={styles.secondary} onClick={() => setAdding((v) => !v)}>
            {adding ? 'Cancel' : 'Add an extra class'}
          </button>
        )}
      </div>
      <FormError message={error} />

      {adding && (
        <form className={`${styles.card} ${styles.form}`} onSubmit={addExtra}>
          <Field label="Date" name="date" type="date" required />
          <Field label="Starts at" name="time" type="time" required />
          <Field
            label="Length (minutes)"
            name="durationMin"
            type="number"
            min="15"
            step="5"
            required
            defaultValue="60"
          />
          <button className={styles.button}>Add class</button>
        </form>
      )}

      {sessions.length === 0 ? (
        <p className={styles.muted}>No upcoming classes. Add a weekly schedule to generate them.</p>
      ) : (
        <ul className={styles.list}>
          {sessions.slice(0, 8).map((s) => (
            <li key={s.id} className={styles.listItem}>
              <span>
                {formatSession(s.startsAt)}{' '}
                {s.isExtra && <span className={styles.badge}>Extra</span>}
              </span>
              <span className={styles.inlineForm}>
                {s.status === 'cancelled' ? (
                  <span className={styles.badge}>
                    Cancelled{s.cancelReason ? `: ${s.cancelReason}` : ''}
                  </span>
                ) : (
                  <>
                    <Link className={styles.secondary} href={`/${slug}/teacher/sessions/${s.id}`}>
                      {s.status === 'held' ? 'Review' : 'Attendance'}
                    </Link>
                    {canWrite && s.status === 'scheduled' && (
                      <button className={styles.secondary} onClick={() => cancel(s)}>
                        Cancel
                      </button>
                    )}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {sessions.length > 8 && (
        <p className={styles.hint}>Showing the next 8 of {sessions.length} in the coming month.</p>
      )}
    </section>
  );
}
