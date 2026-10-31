'use client';

import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
  const [tab, setTab] = useState('invoices');
  const [chosen, setChosen] = useState(false);
  const pickTab = (t: string) => {
    setChosen(true);
    setTab(t);
  };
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

  // Land on Approve when requests are waiting, unless the teacher already picked a tab.
  useEffect(() => {
    if (!chosen && claims.length > 0) setTab('approve');
  }, [claims, chosen]);

  // After any money change: refresh the totals, the queue and the lists below.
  const changed = () => {
    setVersion((v) => v + 1);
    void load();
  };

  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Fees</h1>
      <FormError message={error} />

      {summary && (
        <div className="grid grid-cols-2 gap-3">
          {[
            ['To collect', formatMoney(summary.outstanding), `${summary.studentsOwing} students`],
            ['Overdue', formatMoney(summary.overdue), null],
            ['Collected this month', formatMoney(summary.collectedThisMonth), null],
            ['Waiting for approval', String(summary.pendingClaims), null],
          ].map(([label, value, sub]) => (
            <Card key={label} className="p-4">
              <div className="text-xs text-muted-foreground">{label}</div>
              <div className="text-xl font-semibold">{value}</div>
              {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
            </Card>
          ))}
        </div>
      )}

      <Tabs value={tab} onValueChange={pickTab} className="mt-4">
        <TabsList className="grid h-auto w-full grid-cols-4">
          <TabsTrigger value="approve">
            Approve{claims.length > 0 ? ` (${claims.length})` : ''}
          </TabsTrigger>
          <TabsTrigger value="invoices">Invoices</TabsTrigger>
          <TabsTrigger value="overdue">Overdue</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>
        <TabsContent value="approve">
          <ClaimQueue claims={claims} canWrite={canWrite} onChanged={changed} />
        </TabsContent>
        <TabsContent value="invoices">
          <InvoiceList batches={batches} canWrite={canWrite} refreshKey={version} onChanged={changed} />
        </TabsContent>
        <TabsContent value="overdue">
          <FeeReports refreshKey={version} show="overdue" />
        </TabsContent>
        <TabsContent value="reports">
          <FeeReports refreshKey={version} show="collected" />
        </TabsContent>
      </Tabs>
    </>
  );
}
