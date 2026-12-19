'use client';

import { PLATFORM_ZONE } from '@/lib/dates';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BarRow, Line, PairedBars } from '@/components/platform/charts';
import { count, Stat } from '@/components/platform/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';
import { cn } from '@/lib/utils';

type Range = '30d' | '3m' | '12m';
const RANGES: { key: Range; label: string; since: string }[] = [
  { key: '30d', label: '30 days', since: 'the 30 days before' },
  { key: '3m', label: '3 months', since: 'the 3 months before' },
  { key: '12m', label: '12 months', since: 'the 12 months before' },
];

interface Analytics {
  range: Range;
  headline: {
    revenue: { value: number; previous: number };
    tuitions: { value: number; added: number; addedPrevious: number };
    students: { value: number; atStart: number };
    collected: { share: number | null; billed: number; collected: number };
  };
  months: { month: string; billed: number; received: number; tuitions: number; students: number }[];
  bySize: { label: string; count: number }[];
  biggest: { id: string; name: string; slug: string; students: number; monthlyPrice: number | null }[];
  usage: {
    totals: { classesHeld: number; attendanceMarks: number; paymentsRecorded: number };
    perTuition: { id: string; name: string; slug: string; classesHeld: number; marks: number; payments: number }[];
  };
  inactive: { id: string; name: string; slug: string; lastMarked: string | null; students: number }[];
  inactiveAfterDays: number;
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function percentChange(now: number, before: number): string {
  if (before === 0) return now === 0 ? 'No change' : 'New this period';
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? 'No change' : `${signed(pct)}% vs before`;
}

function downloadCsv(data: Analytics) {
  const rows = [
    ['month', 'billed_rupees', 'received_rupees', 'tuitions', 'students'],
    ...data.months.map((m) => [m.month.slice(0, 7), m.billed / 100, m.received / 100, m.tuitions, m.students]),
  ];
  const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tuitioni-analytics-${data.range}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// The numbers across all tuitions: money, growth, size, use, and who has gone quiet.
export default function AnalyticsPage() {
  const request = usePlatformRequest();
  const [range, setRange] = useState<Range>('12m');
  const [data, setData] = useState<Analytics | null>(null);

  useEffect(() => {
    let live = true;
    request<Analytics>(`/platform/analytics?range=${range}`)
      .then((d) => live && setData(d))
      .catch((err) => toast.error(describeError(err)));
    return () => {
      live = false;
    };
  }, [request, range]);

  const months = data?.months.map((m) => m.month) ?? [];
  const h = data?.headline;
  const maxSize = Math.max(0, ...(data?.bySize.map((s) => s.count) ?? []));
  const sinceText = RANGES.find((r) => r.key === range)!.since;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Analytics</h1>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Time range" className="flex rounded-md bg-muted p-1">
            {RANGES.map((r) => (
              <button
                key={r.key}
                aria-pressed={range === r.key}
                onClick={() => setRange(r.key)}
                className={cn(
                  'rounded-sm px-3 py-1 text-sm font-medium text-muted-foreground',
                  range === r.key && 'bg-background text-foreground shadow-sm',
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
          <Button variant="outline" size="icon" aria-label="Download as CSV" disabled={!data} onClick={() => data && downloadCsv(data)}>
            <Download className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {!data || !h ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Money received" value={formatMoney(h.revenue.value)} sub={percentChange(h.revenue.value, h.revenue.previous)} />
          <Stat
            label="Tuitions"
            value={h.tuitions.value}
            sub={`${signed(h.tuitions.added)} in this range`}
          />
          <Stat
            label="Students"
            value={h.students.value}
            sub={`${signed(h.students.value - h.students.atStart)} in this range`}
          />
          <Stat
            label="Bills collected"
            value={h.collected.share === null ? '—' : `${h.collected.share}%`}
            sub={h.collected.share === null ? 'No bills due in this range' : `${formatMoney(h.collected.collected)} of ${formatMoney(h.collected.billed)}`}
          />
        </div>
      )}
      <p className="-mt-3 text-xs text-muted-foreground">Compared with {sinceText}. Charts show monthly figures.</p>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4 md:col-span-2">
          <h2 className="font-medium">Billed and received</h2>
          {data ? (
            <>
              <PairedBars
                months={months}
                a={data.months.map((m) => m.billed)}
                b={data.months.map((m) => m.received)}
                format={formatMoney}
                label="Money billed and received each month"
              />
              <div className="mt-1 flex gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-muted-foreground/40" /> Billed for the month</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-primary" /> Received in the month</span>
              </div>
            </>
          ) : (
            <Skeleton className="mt-2 h-32 w-full" />
          )}
        </Card>
        <Card className="p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-medium">Students</h2>
            {data && <span className="text-sm text-muted-foreground">{data.months.at(-1)?.students} now</span>}
          </div>
          {data ? <Line months={months} values={data.months.map((m) => m.students)} label="Students enrolled at the end of each month" /> : <Skeleton className="mt-2 h-32 w-full" />}
        </Card>
        <Card className="p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-medium">Tuitions</h2>
            {data && <span className="text-sm text-muted-foreground">{data.months.at(-1)?.tuitions} now</span>}
          </div>
          {data ? <Line months={months} values={data.months.map((m) => m.tuitions)} label="Approved tuitions at the end of each month" /> : <Skeleton className="mt-2 h-32 w-full" />}
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2 p-4">
          <h2 className="font-medium">Tuitions by size</h2>
          {data?.bySize.map((s) => <BarRow key={s.label} label={s.label} count={s.count} max={maxSize} />)}
        </Card>
        <Card className="p-4">
          <h2 className="mb-1 font-medium">Biggest tuitions</h2>
          {data && data.biggest.length === 0 && <p className="text-sm text-muted-foreground">No students yet.</p>}
          <div className="divide-y">
            {data?.biggest.map((t) => (
              <Link key={t.id} href={`/platform/tuitions/${t.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:underline">
                <span className="min-w-0 truncate">{t.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  {count(t.students, 'student')}
                  {t.monthlyPrice !== null ? ` · ${formatMoney(t.monthlyPrice)}` : ''}
                </span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <section aria-labelledby="usage-h" className="space-y-3">
        <h2 id="usage-h" className="font-medium">Usage in the last {RANGES.find((r) => r.key === range)!.label.toLowerCase()}</h2>
        {data && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Classes held" value={data.usage.totals.classesHeld.toLocaleString('en-IN')} />
              <Stat label="Attendance marked" value={data.usage.totals.attendanceMarks.toLocaleString('en-IN')} />
              <Stat label="Payments recorded" value={data.usage.totals.paymentsRecorded.toLocaleString('en-IN')} />
            </div>
            <Card className="divide-y">
              <div className="grid grid-cols-[1fr_3.5rem_3.5rem_4.5rem] gap-x-2 px-4 py-2 text-xs text-muted-foreground">
                <span>Most active</span><span className="text-right">Classes</span><span className="text-right">Marks</span><span className="text-right">Payments</span>
              </div>
              {data.usage.perTuition.map((u) => (
                <Link key={u.id} href={`/platform/tuitions/${u.id}`} className="grid grid-cols-[1fr_3.5rem_3.5rem_4.5rem] gap-x-2 px-4 py-2 text-sm hover:bg-accent">
                  <span className="min-w-0 truncate">{u.name}</span>
                  <span className="text-right tabular-nums">{u.classesHeld}</span>
                  <span className="text-right tabular-nums">{u.marks}</span>
                  <span className="text-right tabular-nums">{u.payments}</span>
                </Link>
              ))}
            </Card>
          </>
        )}
      </section>

      <section aria-labelledby="quiet-h" className="space-y-2">
        <h2 id="quiet-h" className="font-medium">Quiet for {data?.inactiveAfterDays ?? 30} days</h2>
        <p className="text-sm text-muted-foreground">Live tuitions where nobody has marked attendance. Worth a call.</p>
        {data && data.inactive.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every live tuition has been in use.</p>
        ) : (
          <Card className="divide-y">
            {data?.inactive.map((t) => (
              <Link key={t.id} href={`/platform/tuitions/${t.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-accent">
                <span className="min-w-0 truncate">{t.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  {count(t.students, 'student')} · {t.lastMarked ? `last marked ${new Date(t.lastMarked).toLocaleDateString('en-IN', { timeZone: PLATFORM_ZONE, day: 'numeric', month: 'short' })}` : 'never marked'}
                </span>
              </Link>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}
