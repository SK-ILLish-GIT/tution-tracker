'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Stat } from '@/components/platform/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { describeError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';
import { InvoicesTab } from './InvoicesTab';
import { SlabsTab } from './SlabsTab';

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

// What tuitions owe you: the bills, and the prices they are made from.
export default function PlatformBilling() {
  const request = usePlatformRequest();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [version, setVersion] = useState(0);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      setSummary(await request<Summary>('/platform/billing/summary'));
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load, version]);

  const changed = () => setVersion((v) => v + 1);

  async function run() {
    setRunning(true);
    try {
      const r = await request<RunResult>('/platform/billing/run', { body: {} });
      const parts = [`${r.invoicesCreated} ${r.invoicesCreated === 1 ? 'bill' : 'bills'} created`];
      if (r.needPrice.length) parts.push(`${r.needPrice.length} waiting for a price`);
      if (r.workspacesSuspended) parts.push(`${r.workspacesSuspended} made read-only`);
      if (r.workspacesRestored) parts.push(`${r.workspacesRestored} restored`);
      toast.success(parts.join(', '));
      changed();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Billing</h1>
        <Button variant="outline" onClick={run} disabled={running}>
          {running ? 'Running…' : 'Run billing now'}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Tuitions are billed on the 1st for the month that just ended, on the cheapest plan that fits
        their peak students and teachers. The first month after signing up is free. A bill more than
        30 days overdue makes the tuition read-only until it is paid.
      </p>

      {summary === null ? (
        <div className="grid grid-cols-3 gap-2 md:gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 md:gap-3">
          <Stat label="To collect" value={formatMoney(summary.outstanding)} />
          <Stat
            label="Overdue bills"
            value={summary.overdueInvoices}
            tone={summary.overdueInvoices > 0 ? 'bad' : undefined}
          />
          <Stat label="Received" value={formatMoney(summary.collectedThisMonth)} sub="this month" />
        </div>
      )}

      <Tabs defaultValue="bills">
        <TabsList className="grid h-auto w-full grid-cols-2">
          <TabsTrigger value="bills">Bills</TabsTrigger>
          <TabsTrigger value="prices">Prices</TabsTrigger>
        </TabsList>
        <TabsContent value="bills" className="mt-3">
          <InvoicesTab refreshKey={version} onChanged={changed} />
        </TabsContent>
        <TabsContent value="prices" className="mt-3">
          <SlabsTab refreshKey={version} onSaved={changed} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
