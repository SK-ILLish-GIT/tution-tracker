'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PickMenu } from '@/components/PickMenu';
import { Pill, Stat } from '@/components/platform/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

interface Dashboard {
  totals: {
    tuitions: number;
    students: number;
    collectedThisMonth: number;
    overdueAmount: number;
    overdueInvoices: number;
  };
  pending: {
    id: string;
    name: string;
    slug: string;
    createdAt: string;
    ownerName: string | null;
    ownerEmail: string | null;
  }[];
  attention: { id: string; name: string; slug: string; kind: string; days?: number }[];
}

const ATTENTION: Record<string, { tone: 'bad' | 'warn' | 'muted'; label: (d?: number) => string }> =
  {
    overdue: { tone: 'bad', label: (d) => `Overdue ${d} days` },
    needs_price: { tone: 'warn', label: () => 'Needs a price' },
    over_limit: { tone: 'warn', label: () => 'Over its plan' },
    read_only_unpaid: { tone: 'bad', label: () => 'Read-only, unpaid' },
    suspended: { tone: 'muted', label: () => 'Suspended' },
  };

// Home of the console: the numbers, who is waiting to be let in, and what needs a look.
export default function PlatformHome() {
  const request = usePlatformRequest();
  const [data, setData] = useState<Dashboard | null>(null);
  const [fees, setFees] = useState<Record<string, 'admin' | 'teacher'>>({});

  const load = useCallback(async () => {
    try {
      setData(await request<Dashboard>('/platform/dashboard'));
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: string, action: 'approve' | 'reject') {
    try {
      await request(`/platform/institutes/${id}/${action}`, {
        method: 'POST',
        body: action === 'approve' ? { feesHandledBy: fees[id] ?? 'admin' } : {},
      });
      toast.success(action === 'approve' ? 'Tuition approved' : 'Tuition rejected');
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>

      {data === null ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Tuitions" value={data.totals.tuitions} />
          <Stat label="Students" value={data.totals.students} sub="enrolled now" />
          <Stat label="Collected this month" value={formatMoney(data.totals.collectedThisMonth)} />
          <Stat
            label="Overdue"
            value={formatMoney(data.totals.overdueAmount)}
            sub={`${data.totals.overdueInvoices} ${data.totals.overdueInvoices === 1 ? 'bill' : 'bills'}`}
            tone={data.totals.overdueAmount > 0 ? 'bad' : undefined}
          />
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="pending-h">
          <h2 id="pending-h" className="mb-2 font-medium">
            Waiting for approval{data ? ` (${data.pending.length})` : ''}
          </h2>
          <Card className="divide-y">
            {data === null ? (
              <Skeleton className="h-20 w-full" />
            ) : data.pending.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Nothing waiting.</p>
            ) : (
              data.pending.map((p) => (
                <div key={p.id} className="space-y-3 p-4">
                  <div>
                    <Link
                      href={`/platform/tuitions/${p.id}`}
                      className="font-medium hover:underline"
                    >
                      {p.name}
                    </Link>{' '}
                    <span className="text-sm text-muted-foreground">/{p.slug}</span>
                    <div className="text-sm text-muted-foreground">
                      {p.ownerName ?? 'No owner'}
                      {p.ownerEmail ? ` · ${p.ownerEmail}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-2 text-sm text-muted-foreground">
                      Fees handled by
                      <PickMenu
                        label={`Fees handled by, ${p.name}`}
                        className="h-9 w-36"
                        placeholder="Admin"
                        value={fees[p.id] ?? 'admin'}
                        options={[
                          { value: 'admin', label: 'Admin' },
                          { value: 'teacher', label: 'Teachers' },
                        ]}
                        onPick={(v) => setFees({ ...fees, [p.id]: v as 'admin' | 'teacher' })}
                      />
                    </span>
                    <Button size="sm" onClick={() => decide(p.id, 'approve')}>
                      Approve
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => decide(p.id, 'reject')}>
                      Reject
                    </Button>
                  </div>
                </div>
              ))
            )}
          </Card>
        </section>

        <section aria-labelledby="attn-h">
          <h2 id="attn-h" className="mb-2 font-medium">
            Needs attention
          </h2>
          <Card className="divide-y">
            {data === null ? (
              <Skeleton className="h-20 w-full" />
            ) : data.attention.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Everything is in order.</p>
            ) : (
              data.attention.map((a) => {
                const meta = ATTENTION[a.kind] ?? ATTENTION.suspended!;
                return (
                  <Link
                    key={`${a.id}-${a.kind}`}
                    href={`/platform/tuitions/${a.id}`}
                    className="flex items-center justify-between gap-3 p-4 hover:bg-accent"
                  >
                    <span className="min-w-0 truncate">{a.name}</span>
                    <Pill tone={meta.tone}>{meta.label(a.days)}</Pill>
                  </Link>
                );
              })
            )}
          </Card>
        </section>
      </div>
    </div>
  );
}
