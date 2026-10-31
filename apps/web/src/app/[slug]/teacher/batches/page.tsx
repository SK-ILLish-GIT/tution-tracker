'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import { ScheduleEditor } from '@/components/ScheduleEditor';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { describeSchedule, formatMoney, rupeesToPaise, type ScheduleRule } from '@/lib/format';

interface Batch {
  id: string;
  name: string;
  subject: string | null;
  status: string;
  monthlyFee: number;
  activeStudents: number;
  schedule: ScheduleRule[];
}

const today = () => new Date().toLocaleDateString('en-CA');

export default function BatchesPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request, user } = useAuth();
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      setBatches((await request<{ batches: Batch[] }>('/batches')).batches);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    if (user && user.role !== 'teacher') router.replace(`/${slug}/student`);
    else void load();
  }, [load, user, router, slug]);

  async function onCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const form = e.currentTarget;
    const v = formToObject(form);
    const monthlyFee = rupeesToPaise(v.monthlyFee);
    if (monthlyFee === undefined) {
      setError('Enter the monthly fee in rupees.');
      setBusy(false);
      return;
    }
    try {
      const res = await request<{ batch: Batch }>('/batches', {
        body: {
          name: v.name,
          subject: v.subject,
          location: v.location,
          startDate: v.startDate,
          endDate: v.endDate,
          monthlyFee,
          admissionFee: rupeesToPaise(v.admissionFee),
          schedule: rules,
        },
      });
      router.push(`/${slug}/teacher/batches/${res.batch.id}`);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  const visible = (batches ?? []).filter((b) => showArchived || b.status === 'active');

  return (
    <>
      <h1>Batches</h1>
      <FormError message={error} />

      <section className={styles.stack} aria-labelledby="list-heading">
        <div className={styles.row}>
          <h2 id="list-heading">Your batches</h2>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Show archived
          </label>
        </div>
        {batches === null ? (
          <p role="status">Loading…</p>
        ) : visible.length === 0 ? (
          <p className={styles.muted}>No batches yet. Create one below.</p>
        ) : (
          <ul className={styles.list}>
            {visible.map((b) => (
              <li key={b.id} className={styles.listItem}>
                <div>
                  <Link href={`/${slug}/teacher/batches/${b.id}`}>
                    <strong>{b.name}</strong>
                  </Link>{' '}
                  {b.status === 'archived' && <span className={styles.badge}>Archived</span>}
                  <div className={styles.muted}>{describeSchedule(b.schedule)}</div>
                </div>
                <div className={styles.hint}>
                  {formatMoney(b.monthlyFee)}/month · {b.activeStudents} students
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        className={styles.card}
        aria-labelledby="new-heading"
        style={{ marginTop: '1.5rem' }}
      >
        <h2 id="new-heading">New batch</h2>
        <form className={styles.form} onSubmit={onCreate}>
          <Field label="Batch name" name="name" required hint="e.g. Class 10 Maths, Evening" />
          <Field label="Subject" name="subject" />
          <Field label="Location" name="location" hint="Address or room where classes are held" />
          <Field label="Starts on" name="startDate" type="date" required defaultValue={today()} />
          <Field label="Ends on (optional)" name="endDate" type="date" />
          <Field
            label="Monthly fee (₹)"
            name="monthlyFee"
            type="number"
            step="0.01"
            min="0"
            required
          />
          <Field
            label="One-time admission fee (₹, optional)"
            name="admissionFee"
            type="number"
            step="0.01"
            min="0"
          />
          <ScheduleEditor rules={rules} onChange={setRules} />
          <button className={styles.button} disabled={busy}>
            {busy ? 'Creating…' : 'Create batch'}
          </button>
        </form>
      </section>
    </>
  );
}
