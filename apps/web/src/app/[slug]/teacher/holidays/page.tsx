'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Holiday {
  id: string;
  date: string;
  name: string;
  batchId: string | null;
}

interface BatchOption {
  id: string;
  name: string;
}

export default function HolidaysPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request, user, institute } = useAuth();
  const [holidays, setHolidays] = useState<Holiday[] | null>(null);
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      const from = new Date().toLocaleDateString('en-CA');
      const [h, b] = await Promise.all([
        request<{ holidays: Holiday[] }>(`/holidays?from=${from}`),
        request<{ batches: BatchOption[] }>('/batches?status=active'),
      ]);
      setHolidays(h.holidays);
      setBatches(b.batches);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    if (user && user.role !== 'teacher') router.replace(`/${slug}/student`);
    else void load();
  }, [load, user, router, slug]);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formToObject(form);
    setError(null);
    try {
      await request('/holidays', {
        body: { date: v.date, name: v.name, batchId: v.batchId || undefined },
      });
      form.reset();
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function remove(h: Holiday) {
    setError(null);
    try {
      await request(`/holidays/${h.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  const batchName = (id: string | null) =>
    id ? (batches.find((b) => b.id === id)?.name ?? 'One batch') : 'All batches';

  return (
    <>
      <h1>Holidays</h1>
      <p className={styles.muted}>
        Classes on a holiday are cancelled and not scheduled. Removing a holiday brings them back.
      </p>
      <FormError message={error} />

      {canWrite && (
        <form className={`${styles.card} ${styles.form}`} onSubmit={add}>
          <Field label="Date" name="date" type="date" required />
          <Field label="Reason" name="name" required hint="e.g. Diwali" />
          <label className={styles.label}>
            Applies to
            <select className={styles.input} name="batchId" defaultValue="">
              <option value="">All batches</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <button className={styles.button}>Add holiday</button>
        </form>
      )}

      <section className={styles.stack} aria-label="Upcoming holidays">
        {holidays === null ? (
          <p role="status">Loading…</p>
        ) : holidays.length === 0 ? (
          <p className={styles.muted}>No upcoming holidays.</p>
        ) : (
          <ul className={styles.list}>
            {holidays.map((h) => (
              <li key={h.id} className={styles.listItem}>
                <span>
                  <strong>{h.date}</strong> · {h.name}{' '}
                  <span className={styles.badge}>{batchName(h.batchId)}</span>
                </span>
                {canWrite && (
                  <button
                    className={styles.secondary}
                    onClick={() => remove(h)}
                    aria-label={`Remove ${h.name} on ${h.date}`}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
