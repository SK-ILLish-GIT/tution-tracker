'use client';

import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { usePlatformRequest } from '@/lib/platform';

interface InstituteRow {
  id: string;
  name: string;
  slug: string;
  subject: string | null;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  status: 'active' | 'suspended';
  suspendedReason: 'manual' | 'overdue' | null;
  students: number;
  activeStudents: number;
  batches: number;
  feesHandledBy: 'admin' | 'teacher';
}

type Action = 'approve' | 'reject' | 'suspend' | 'reactivate';

// Super-admin home: pending approvals first, then usage per teacher.
export default function PlatformHome() {
  const request = usePlatformRequest();
  const [rows, setRows] = useState<InstituteRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await request<{ institutes: InstituteRow[] }>('/platform/institutes')).institutes);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  // Who handles fees is chosen when a workspace is approved, and can be changed later.
  const [fees, setFees] = useState<Record<string, 'admin' | 'teacher'>>({});

  async function setHandler(id: string, handledBy: 'admin' | 'teacher') {
    setError(null);
    try {
      await request(`/platform/institutes/${id}/fees-handler`, { method: 'POST', body: { handledBy } });
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function act(id: string, action: Action) {
    setError(null);
    try {
      await request(`/platform/institutes/${id}/${action}`, {
        method: 'POST',
        body: action === 'approve' ? { feesHandledBy: fees[id] ?? 'admin' } : {},
      });
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  const pending = rows?.filter((r) => r.approvalStatus === 'pending') ?? [];

  return (
    <>
      <h1>Teachers</h1>
      <FormError message={error} />

      <section className={styles.card} aria-labelledby="pending-heading">
        <h2 id="pending-heading">Pending approvals ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className={styles.muted}>Nothing waiting.</p>
        ) : (
          <ul className={styles.list}>
            {pending.map((r) => (
              <li key={r.id} className={styles.listItem}>
                <span>
                  <strong>{r.name}</strong> <span className={styles.muted}>/{r.slug}</span>
                </span>
                <span className={styles.row}>
                  <label>
                    Fees handled by{' '}
                    <select
                      value={fees[r.id] ?? 'admin'}
                      onChange={(e) => setFees({ ...fees, [r.id]: e.target.value as 'admin' | 'teacher' })}
                    >
                      <option value="admin">Admin</option>
                      <option value="teacher">Teachers</option>
                    </select>
                  </label>
                  <button className={styles.button} onClick={() => act(r.id, 'approve')}>
                    Approve
                  </button>
                  <button className={styles.secondary} onClick={() => act(r.id, 'reject')}>
                    Reject
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.stack} aria-labelledby="usage-heading">
        <h2 id="usage-heading">All teachers</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Workspace</th>
                <th>Approval</th>
                <th>State</th>
                <th>Students</th>
                <th>Enrolled now</th>
                <th>Batches</th>
                <th>Fees handled by</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.name} <span className={styles.muted}>/{r.slug}</span>
                  </td>
                  <td>{r.approvalStatus}</td>
                  <td>
                    {r.status === 'suspended'
                      ? r.suspendedReason === 'overdue'
                        ? 'Read-only (unpaid invoice)'
                        : 'Read-only (suspended)'
                      : 'Active'}
                  </td>
                  <td>{r.students}</td>
                  <td>{r.activeStudents}</td>
                  <td>{r.batches}</td>
                  <td>
                    <select
                      aria-label={`Fees handled by, ${r.name}`}
                      value={r.feesHandledBy}
                      onChange={(e) => void setHandler(r.id, e.target.value as 'admin' | 'teacher')}
                    >
                      <option value="admin">Admin</option>
                      <option value="teacher">Teachers</option>
                    </select>
                  </td>
                  <td>
                    {r.status === 'active' ? (
                      <button className={styles.secondary} onClick={() => act(r.id, 'suspend')}>
                        Suspend
                      </button>
                    ) : (
                      <button className={styles.secondary} onClick={() => act(r.id, 'reactivate')}>
                        Reactivate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.hint}>
          Reactivating a workspace that still has an invoice more than 30 days overdue makes it
          read-only again at the next billing run. Record the payment or void the invoice instead.
        </p>
      </section>
    </>
  );
}
