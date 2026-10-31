'use client';

import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';
import { PlatformInvoices } from './PlatformInvoices';
import { PricesTable } from './PricesTable';
import { SlabEditor } from './SlabEditor';

interface Summary {
  outstanding: number;
  overdueInvoices: number;
  collectedThisMonth: number;
}

interface RunResult {
  invoicesCreated: number;
  needPrice: { instituteId: string }[];
  workspacesSuspended: number;
  workspacesRestored: number;
}

// Billing the teachers: what is owed, the price slabs, custom prices and the invoices.
export default function PlatformBilling() {
  const request = usePlatformRequest();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      setSummary(await request<Summary>('/platform/billing/summary'));
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const changed = () => setVersion((v) => v + 1);

  async function run() {
    setRunning(true);
    setError(null);
    try {
      setResult(await request<RunResult>('/platform/billing/run', { body: {} }));
      changed();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <div className={styles.row}>
        <h1>Billing</h1>
        <button className={styles.secondary} onClick={run} disabled={running}>
          {running ? 'Running…' : 'Run billing now'}
        </button>
      </div>
      <p className={styles.muted}>
        Teachers are billed on the 1st for the month that just ended, by their peak number of
        enrolled students. The first month after signing up is free. An invoice more than 30 days
        overdue makes the workspace read-only until it is paid.
      </p>
      <FormError message={error} />
      {result && (
        <p className={styles.success} role="status">
          {result.invoicesCreated} invoice{result.invoicesCreated === 1 ? '' : 's'} created
          {result.needPrice.length > 0 ? `, ${result.needPrice.length} waiting for a price` : ''}
          {result.workspacesSuspended > 0 ? `, ${result.workspacesSuspended} made read-only` : ''}
          {result.workspacesRestored > 0 ? `, ${result.workspacesRestored} restored` : ''}.
        </p>
      )}

      {summary && (
        <div className={styles.grid}>
          <div className={styles.statTile}>
            <div className={styles.hint}>Still to collect</div>
            <div className={styles.statValue}>{formatMoney(summary.outstanding)}</div>
          </div>
          <div className={styles.statTile}>
            <div className={styles.hint}>Overdue invoices</div>
            <div className={styles.statValue}>{summary.overdueInvoices}</div>
          </div>
          <div className={styles.statTile}>
            <div className={styles.hint}>Received this month</div>
            <div className={styles.statValue}>{formatMoney(summary.collectedThisMonth)}</div>
          </div>
        </div>
      )}

      <PlatformInvoices refreshKey={version} onChanged={changed} />
      <PricesTable refreshKey={version} />
      <SlabEditor onSaved={changed} />
    </>
  );
}
