'use client';

import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Collection {
  total: number;
  rows: { label: string; total: number; payments: number }[];
}

export function ReportsTab({ refreshKey }: { refreshKey: number }) {
  const { request, download } = useAuth();
  const [month, setMonth] = useState(() => new Date().toLocaleDateString('en-CA').slice(0, 7));
  const [groupBy, setGroupBy] = useState<'batch' | 'method'>('batch');
  const [data, setData] = useState<Collection | null>(null);

  useEffect(() => {
    setData(null);
    request<Collection>(`/reports/collection?month=${month}&groupBy=${groupBy}`)
      .then(setData)
      .catch((err) => toast.error(describeError(err)));
  }, [request, month, groupBy, refreshKey]);

  const shift = (n: number) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y!, m! - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const label = new Date(`${month}-01T12:00:00`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
  const max = Math.max(1, ...(data?.rows ?? []).map((r) => r.total));
  const payments = (data?.rows ?? []).reduce((n, r) => n + r.payments, 0);
  const save = (path: string, name: string) =>
    download(path, name).catch((err) => toast.error(describeError(err)));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => shift(-1)}>
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <span className="font-medium">{label}</span>
        <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => shift(1)}>
          <ChevronRight className="h-5 w-5" />
        </Button>
      </div>

      <Card className="p-4">
        <div className="text-xs text-muted-foreground">Collected</div>
        <div className="text-2xl font-semibold">{data ? formatMoney(data.total) : '–'}</div>
        <div className="text-xs text-muted-foreground">
          {data ? `${payments} payment${payments === 1 ? '' : 's'}` : ' '}
        </div>
      </Card>

      <div className="flex gap-2" role="group" aria-label="Group by">
        {(['batch', 'method'] as const).map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={groupBy === g}
            onClick={() => setGroupBy(g)}
            className={cn(
              'rounded-full px-3 py-1 text-xs font-medium',
              groupBy === g ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground',
            )}
          >
            {g === 'batch' ? 'By batch' : 'By method'}
          </button>
        ))}
      </div>

      {data === null ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : data.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payments this month.</p>
      ) : (
        <ul className="space-y-3">
          {data.rows.map((r) => (
            <li key={r.label}>
              <div className="flex justify-between text-sm">
                <span>{r.label}</span>
                <span className="font-medium">{formatMoney(r.total)}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-muted" aria-hidden>
                <div
                  className="h-2 rounded-full bg-primary"
                  style={{ width: `${Math.round((r.total / max) * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-2">
        <Button
          variant="outline"
          onClick={() =>
            save(
              `/reports/collection?month=${month}&groupBy=${groupBy}&format=csv`,
              `collected-${month}.csv`,
            )
          }
        >
          <Download className="mr-2 h-4 w-4" aria-hidden /> Download this month (CSV)
        </Button>
        <Button
          variant="outline"
          onClick={() => save('/reports/defaulters?format=csv', 'overdue-fees.csv')}
        >
          <Download className="mr-2 h-4 w-4" aria-hidden /> Download overdue list (CSV)
        </Button>
      </div>
    </div>
  );
}
