'use client';

import { useCallback, useEffect, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Notice {
  id: string;
  batchId: string | null;
  batchName: string | null;
  title: string;
  body: string;
  author: string;
  createdAt: string;
}

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export default function NoticesPage() {
  const { request, user, institute } = useAuth();
  const isTeacher = user?.role === 'teacher';
  const canWrite =
    isTeacher && institute?.approvalStatus === 'approved' && institute.status === 'active';
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [batches, setBatches] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [n, b] = await Promise.all([
        request<{ notices: Notice[] }>('/notices?pageSize=50'),
        isTeacher
          ? request<{ batches: { id: string; name: string }[] }>('/batches?status=active')
          : Promise.resolve({ batches: [] }),
      ]);
      setNotices(n.notices);
      setBatches(b.batches);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request, isTeacher]);

  useEffect(() => {
    if (user) void load();
  }, [load, user]);

  async function post(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formToObject(form);
    setError(null);
    setNotice(null);
    try {
      await request('/notices', { body: { title: v.title, body: v.body, batchId: v.batchId } });
      form.reset();
      setNotice('Posted. The students were notified.');
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function remove(n: Notice) {
    if (!confirm(`Delete “${n.title}”? Students will no longer see it.`)) return;
    setError(null);
    try {
      await request(`/notices/${n.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <>
      <h1>Notices</h1>
      <FormError message={error} />
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}

      {canWrite && (
        <form
          className={`${styles.card} ${styles.form}`}
          onSubmit={post}
          aria-label="Post a notice"
        >
          <Field label="Title" name="title" required />
          <div className={styles.field}>
            <label className={styles.label} htmlFor="notice-body">
              Message
            </label>
            <textarea
              id="notice-body"
              className={styles.input}
              name="body"
              rows={4}
              maxLength={2000}
              required
            />
          </div>
          <label className={styles.label}>
            Send to
            <select className={styles.input} name="batchId" defaultValue="">
              <option value="">Everyone in my workspace</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  Only {b.name}
                </option>
              ))}
            </select>
          </label>
          <button className={styles.button}>Post notice</button>
        </form>
      )}

      <section className={styles.stack} aria-label="Notices">
        {notices === null ? (
          <p role="status">Loading…</p>
        ) : notices.length === 0 ? (
          <p className={styles.muted}>
            {isTeacher ? 'You have not posted any notices.' : 'No notices yet.'}
          </p>
        ) : (
          <ul className={styles.list}>
            {notices.map((n) => (
              <li key={n.id} className={styles.listItem}>
                <div style={{ flex: 1 }}>
                  <strong>{n.title}</strong>{' '}
                  <span className={styles.badge}>{n.batchName ?? 'Everyone'}</span>
                  <p style={{ whiteSpace: 'pre-wrap', margin: '0.35rem 0' }}>{n.body}</p>
                  <div className={styles.hint}>
                    {n.author} · {when(n.createdAt)}
                  </div>
                </div>
                {canWrite && (
                  <button className={styles.secondary} onClick={() => remove(n)}>
                    Delete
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
