'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Student {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  status: 'active' | 'inactive';
  activeBatches: number;
}

const PAGE_SIZE = 25;

export default function StudentsPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request, user, institute } = useAuth();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ students: Student[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (query.trim()) params.set('q', query.trim());
      setData(await request(`/students?${params}`));
    } catch (err) {
      setError(describeError(err));
    }
  }, [request, query, page]);

  useEffect(() => {
    if (user && user.role !== 'teacher') {
      router.replace(`/${slug}/student`);
      return;
    }
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load, user, router, slug]);

  async function setStatus(s: Student, status: 'active' | 'inactive') {
    if (
      status === 'inactive' &&
      !confirm(
        `Deactivate ${s.fullName}? They are withdrawn from all batches and can no longer sign in. History is kept.`,
      )
    )
      return;
    setError(null);
    try {
      await request(`/students/${s.id}/status`, { method: 'PATCH', body: { status } });
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <h1>Students</h1>
      <p className={styles.muted}>
        Students sign up at <code>/{slug}</code>. Open a batch to enroll them.
      </p>
      <FormError message={error} />
      <label className={styles.label} htmlFor="search">
        Search
      </label>
      <input
        id="search"
        className={styles.input}
        type="search"
        placeholder="Name, email or phone"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(1);
        }}
      />

      <section className={styles.stack} aria-label="Student list">
        {data === null ? (
          <p role="status">Loading…</p>
        ) : data.students.length === 0 ? (
          <p className={styles.muted}>
            {query ? 'No matching students.' : 'No students have signed up yet.'}
          </p>
        ) : (
          <ul className={styles.list}>
            {data.students.map((s) => (
              <li key={s.id} className={styles.listItem}>
                <div>
                  <strong>{s.fullName}</strong>{' '}
                  {s.status === 'inactive' && <span className={styles.badge}>Inactive</span>}
                  <div className={styles.muted}>
                    {s.email}
                    {s.phone ? ` · ${s.phone}` : ''}
                  </div>
                  {s.guardianName && (
                    <div className={styles.hint}>
                      Guardian: {s.guardianName}
                      {s.guardianPhone ? ` · ${s.guardianPhone}` : ''}
                    </div>
                  )}
                </div>
                <div className={styles.inlineForm}>
                  <span className={styles.hint}>
                    {s.activeBatches} {s.activeBatches === 1 ? 'batch' : 'batches'}
                  </span>
                  {canWrite &&
                    (s.status === 'active' ? (
                      <button className={styles.secondary} onClick={() => setStatus(s, 'inactive')}>
                        Deactivate
                      </button>
                    ) : (
                      <button className={styles.secondary} onClick={() => setStatus(s, 'active')}>
                        Reactivate
                      </button>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        {data && pages > 1 && (
          <div className={styles.row}>
            <button
              className={styles.secondary}
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span className={styles.muted}>
              Page {page} of {pages}
            </span>
            <button
              className={styles.secondary}
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        )}
      </section>
    </>
  );
}
