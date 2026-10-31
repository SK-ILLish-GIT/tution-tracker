'use client';

import { useEffect, useState } from 'react';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatMoney, METHOD_LABEL } from '@/lib/format';

interface Defaulter {
  studentId: string;
  fullName: string;
  phone: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  batchId: string;
  batchName: string;
  overdueInvoices: number;
  outstanding: number;
  oldestDueDate: string;
}

interface Collection {
  total: number;
  rows: { label: string; total: number; payments: number }[];
}

export function FeeReports({
  refreshKey,
  show = 'both',
}: {
  refreshKey: number;
  show?: 'overdue' | 'collected' | 'both';
}) {
  const { request, download } = useAuth();
  const [defaulters, setDefaulters] = useState<Defaulter[] | null>(null);
  const [groupBy, setGroupBy] = useState<'batch' | 'method'>('batch');
  const [collection, setCollection] = useState<Collection | null>(null);
  const [month, setMonth] = useState(() => new Date().toLocaleDateString('en-CA').slice(0, 7));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    request<{ defaulters: Defaulter[] }>('/reports/defaulters')
      .then((r) => setDefaulters(r.defaulters))
      .catch((err) => setError(describeError(err)));
  }, [request, refreshKey]);

  useEffect(() => {
    request<Collection>(`/reports/collection?month=${month}&groupBy=${groupBy}`)
      .then(setCollection)
      .catch((err) => setError(describeError(err)));
  }, [request, month, groupBy, refreshKey]);

  async function save(path: string, filename: string) {
    setError(null);
    try {
      await download(path, filename);
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <>
      {error && <p className={styles.error}>{error}</p>}

      {show !== 'collected' && (
        <section className={styles.stack} aria-labelledby="defaulters-heading">
          <div className={styles.row}>
            <h2 id="defaulters-heading">Overdue ({defaulters?.length ?? 0})</h2>
            <button
              className={styles.secondary}
              onClick={() => save('/reports/defaulters?format=csv', 'overdue-fees.csv')}
            >
              Download CSV
            </button>
          </div>
          {defaulters === null ? (
            <p role="status">Loading…</p>
          ) : defaulters.length === 0 ? (
            <p className={styles.muted}>Nobody has overdue fees.</p>
          ) : (
            <ul className={styles.list}>
              {defaulters.map((d) => (
                <li key={`${d.studentId}-${d.batchId}`} className={styles.listItem}>
                  <div>
                    <strong>{d.fullName}</strong>{' '}
                    <span className={styles.muted}>{d.batchName}</span>
                    <div className={styles.hint}>
                      {d.overdueInvoices} overdue since {formatDate(d.oldestDueDate)}
                      {d.phone ? ` · ${d.phone}` : ''}
                      {d.guardianName
                        ? ` · Guardian ${d.guardianName}${d.guardianPhone ? ` ${d.guardianPhone}` : ''}`
                        : ''}
                    </div>
                  </div>
                  <strong>{formatMoney(d.outstanding)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {show !== 'overdue' && (
        <section className={styles.stack} aria-labelledby="collection-heading">
          <div className={styles.row}>
            <h2 id="collection-heading">Collected</h2>
            <span className={styles.inlineForm}>
              <button
                className={styles.secondary}
                onClick={() =>
                  save(
                    `/reports/collection?month=${month}&groupBy=${groupBy}&format=csv`,
                    `collection-${month}.csv`,
                  )
                }
              >
                Download CSV
              </button>
              <label className={styles.hint}>
                Month
                <input
                  className={styles.input}
                  type="month"
                  value={month}
                  onChange={(e) => e.target.value && setMonth(e.target.value)}
                />
              </label>
              <label className={styles.hint}>
                By
                <select
                  className={styles.input}
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as 'batch' | 'method')}
                >
                  <option value="batch">Batch</option>
                  <option value="method">Payment method</option>
                </select>
              </label>
            </span>
          </div>
          {collection === null ? (
            <p role="status">Loading…</p>
          ) : collection.rows.length === 0 ? (
            <p className={styles.muted}>Nothing was collected this month.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{groupBy === 'batch' ? 'Batch' : 'Method'}</th>
                    <th>Payments</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {collection.rows.map((r) => (
                    <tr key={r.label}>
                      <td>{groupBy === 'method' ? (METHOD_LABEL[r.label] ?? r.label) : r.label}</td>
                      <td>{r.payments}</td>
                      <td>{formatMoney(r.total)}</td>
                    </tr>
                  ))}
                  <tr>
                    <th>Total</th>
                    <th />
                    <th>{formatMoney(collection.total)}</th>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
