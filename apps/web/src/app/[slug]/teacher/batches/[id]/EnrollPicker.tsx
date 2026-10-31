'use client';

import { useEffect, useState } from 'react';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Candidate {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
}

interface Props {
  batchId: string;
  onEnrolled(warnings: { code: string; name: string }[]): void;
  onError(message: string | null): void;
}

// Search the workspace's students who are not yet in this batch, and enroll one.
export function EnrollPicker({ batchId, onEnrolled, onError }: Props) {
  const { request } = useAuth();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Candidate[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Bumped after each enrollment so the list is fetched again even when the query is unchanged.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          notInBatch: batchId,
          status: 'active',
          pageSize: '8',
        });
        if (query.trim()) params.set('q', query.trim());
        const res = await request<{ students: Candidate[] }>(`/students?${params}`);
        setResults(res.students);
      } catch (err) {
        onError(describeError(err));
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, batchId, request, onError, version]);

  async function enroll(studentId: string) {
    setBusyId(studentId);
    onError(null);
    try {
      const res = await request<{ warnings: { code: string; name: string }[] }>(
        `/batches/${batchId}/enrollments`,
        { body: { studentId } },
      );
      setQuery('');
      setVersion((v) => v + 1);
      onEnrolled(res.warnings);
    } catch (err) {
      onError(describeError(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className={styles.card}>
      <label className={styles.label} htmlFor="student-search">
        Add a student
      </label>
      <input
        id="student-search"
        className={styles.input}
        type="search"
        placeholder="Search by name, email or phone"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <p className={styles.hint}>
        Students appear here after they sign up on your page. Fee terms can be changed after
        enrolling.
      </p>
      {results.length === 0 ? (
        <p className={styles.muted} role="status">
          {query ? 'No matching students.' : 'No students available to add.'}
        </p>
      ) : (
        <ul className={styles.list} aria-label="Students you can add">
          {results.map((s) => (
            <li key={s.id} className={styles.listItem}>
              <span>
                {s.fullName} <span className={styles.muted}>{s.email}</span>
              </span>
              <button
                className={styles.secondary}
                disabled={busyId === s.id}
                onClick={() => enroll(s.id)}
                aria-label={`Add ${s.fullName}`}
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
