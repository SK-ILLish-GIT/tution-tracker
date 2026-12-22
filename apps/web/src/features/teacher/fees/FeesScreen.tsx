'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { ApproveTab, type Claim } from './ApproveTab';
import { InvoicesTab } from './InvoicesTab';
import { ReportsTab } from './ReportsTab';

interface Summary {
  outstanding: number;
  overdue: number;
  studentsOwing: number;
  pendingClaims: number;
  collectedThisMonth: number;
}

// Money in one place: what's owed, what's waiting for you, every invoice, and the totals.
export function FeesScreen() {
  const { request, institute, user } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState('invoices');
  const [chosen, setChosen] = useState(false);
  // Only the side the institute gave fee control to (admin or teachers) can change fees.
  const handler = institute?.feesHandledBy ?? 'admin';
  const handles = user?.role === handler;
  const canWrite =
    handles && institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([
        request<Summary>('/reports/fees/summary'),
        request<{ claims: Claim[] }>('/claims?status=pending'),
      ]);
      setSummary(s);
      setClaims(c.claims);
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);

  // Land on Approve when something is waiting, unless the teacher already chose a tab.
  useEffect(() => {
    if (!chosen && claims && claims.length > 0) setTab('approve');
  }, [claims, chosen]);

  const changed = () => {
    setVersion((v) => v + 1);
    void load();
  };
  const paidShare = summary
    ? Math.min(
        100,
        Math.round(
          (summary.collectedThisMonth /
            Math.max(1, summary.collectedThisMonth + summary.outstanding)) *
            100,
        ),
      )
    : 0;

  return (
    <div className="space-y-4">
      <h1 className="text-3xl">Fees</h1>
      {!handles && (
        <p className="text-sm text-muted-foreground">
          Fees are handled by the {handler === 'admin' ? 'admin' : 'teachers'}. You can look, but
          not change them.
        </p>
      )}

      {summary === null ? (
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Card className="bg-lavender p-4">
            <div className="text-sm font-bold">To collect</div>
            <div className="break-words text-xl font-extrabold">
              {formatMoney(summary.outstanding)}
            </div>
            <div
              className={
                summary.overdue > 0 ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'
              }
            >
              {summary.overdue <= 0
                ? `${summary.studentsOwing} ${summary.studentsOwing === 1 ? 'student' : 'students'}`
                : summary.overdue >= summary.outstanding
                  ? `All overdue · ${summary.studentsOwing} ${summary.studentsOwing === 1 ? 'student' : 'students'}`
                  : `${formatMoney(summary.overdue)} of it overdue`}
            </div>
          </Card>
          <Card className="bg-mint p-4">
            <div className="text-sm font-bold">Collected this month</div>
            <div className="break-words text-xl font-extrabold">
              {formatMoney(summary.collectedThisMonth)}
            </div>
            <div className="mt-2 rounded-full border-2 border-ink bg-card" aria-hidden>
              <div className="h-1.5 rounded-full bg-success" style={{ width: `${paidShare}%` }} />
            </div>
          </Card>
        </div>
      )}

      <Tabs
        value={tab}
        onValueChange={(t) => {
          setChosen(true);
          setTab(t);
        }}
      >
        <TabsList className="grid h-auto w-full grid-cols-3">
          <TabsTrigger value="approve">
            Approve{claims && claims.length > 0 ? ` (${claims.length})` : ''}
          </TabsTrigger>
          <TabsTrigger value="invoices">Invoices</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>
        <TabsContent value="approve">
          {claims === null ? (
            <Skeleton className="h-40 w-full rounded-xl" />
          ) : (
            <ApproveTab claims={claims} canWrite={canWrite} onChanged={changed} />
          )}
        </TabsContent>
        <TabsContent value="invoices">
          <InvoicesTab canWrite={canWrite} refreshKey={version} onChanged={changed} />
        </TabsContent>
        <TabsContent value="reports">
          <ReportsTab refreshKey={version} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
