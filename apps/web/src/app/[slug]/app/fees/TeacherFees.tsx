'use client';

import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { ClaimQueue, type Claim } from './ClaimQueue';
import { FeeReports } from './FeeReports';
import { InvoiceList } from './InvoiceList';

export interface FeeSummary {
  outstanding: number;
  overdue: number;
  studentsOwing: number;
  pendingClaims: number;
  collectedThisMonth: number;
}

export function TeacherFees() {
  const { request, institute } = useAuth();
  const [summary, setSummary] = useState<FeeSummary | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [batches, setBatches] = useState<{ id: string; name: string }[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      const [s, c, b] = await Promise.all([
        request<FeeSummary>('/reports/fees/summary'),
        request<{ claims: Claim[] }>('/claims?status=pending'),
        request<{ batches: { id: string; name: string }[] }>('/batches'),
      ]);
      setSummary(s);
      setClaims(c.claims);
      setBatches(b.batches);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  // After any money change: refresh the totals, the queue and the lists below.
  const changed = () => {
    setVersion((v) => v + 1);
    void load();
  };

  return (
    <>
      <h1>Fees</h1>
      <FormError message={error} />

      {summary && (
        <div className={styles.grid}>
          <div className={styles.statTile}>
            <div className={styles.hint}>Still to collect</div>
            <div className={styles.statValue}>{formatMoney(summary.outstanding)}</div>
            <div className={styles.hint}>{summary.studentsOwing} students</div>
          </div>
          <div className={styles.statTile}>
            <div className={styles.hint}>Overdue</div>
            <div className={styles.statValue}>{formatMoney(summary.overdue)}</div>
          </div>
          <div className={styles.statTile}>
            <div className={styles.hint}>Collected this month</div>
            <div className={styles.statValue}>{formatMoney(summary.collectedThisMonth)}</div>
          </div>
          <div className={styles.statTile}>
            <div className={styles.hint}>Waiting for approval</div>
            <div className={styles.statValue}>{summary.pendingClaims}</div>
          </div>
        </div>
      )}

      <ClaimQueue claims={claims} canWrite={canWrite} onChanged={changed} />
      <FeeReports refreshKey={version} />
      <InvoiceList batches={batches} canWrite={canWrite} refreshKey={version} onChanged={changed} />
    </>
  );
}
