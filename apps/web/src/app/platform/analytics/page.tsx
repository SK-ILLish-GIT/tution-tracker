'use client';

import { addMonths, dateKey, PLATFORM_ZONE } from '@/lib/dates';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BarRow, Line, PairedBars } from '@/components/platform/charts';
import { count, Stat, type TuitionRow } from '@/components/platform/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

type Tuition = Pick<TuitionRow, 'id' | 'name' | 'slug'>;
type Filters = { from: string; to: string; tuition: Tuition | undefined };

function defaultFilters(): Filters {
  const to = dateKey(PLATFORM_ZONE);
  return { from: `${addMonths(to.slice(0, 7), -11)}-01`, to, tuition: undefined };
}

interface Analytics {
  from: string;
  to: string;
  instituteId: string | null;
  previous: { from: string; to: string };
  headline: {
    revenue: { value: number; previous: number };
    tuitions: { value: number; added: number; addedPrevious: number };
    students: { value: number; atStart: number };
    collected: { share: number | null; billed: number; collected: number };
  };
  months: { month: string; billed: number; received: number; tuitions: number; students: number }[];
  bySize: { label: string; count: number }[];
  biggest: {
    id: string;
    name: string;
    slug: string;
    students: number;
    monthlyPrice: number | null;
  }[];
  usage: {
    totals: { classesHeld: number; attendanceMarks: number; paymentsRecorded: number };
    perTuition: {
      id: string;
      name: string;
      slug: string;
      classesHeld: number;
      marks: number;
      payments: number;
    }[];
  };
  inactive: {
    id: string;
    name: string;
    slug: string;
    lastMarked: string | null;
    students: number;
  }[];
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function percentChange(now: number, before: number): string {
  if (before === 0) return now === 0 ? 'No change' : 'New this period';
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? 'No change' : `${signed(pct)}% vs before`;
}

function downloadCsv(data: Analytics, tuition?: Tuition) {
  const rows = [
    ['month', 'billed_rupees', 'received_rupees', 'tuitions', 'students'],
    ...data.months.map((m) => [
      m.month.slice(0, 7),
      m.billed / 100,
      m.received / 100,
      m.tuitions,
      m.students,
    ]),
  ];
  const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tuitioni-analytics-${tuition?.slug ?? 'all'}-${data.from}-${data.to}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function AnalyticsFilters({ onApply }: { onApply: (filters: Filters) => void }) {
  const request = usePlatformRequest();
  const [tuitions, setTuitions] = useState<Tuition[]>([]);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(defaultFilters);
  const today = dateKey(PLATFORM_ZONE);

  useEffect(() => {
    let live = true;
    request<{ institutes: Tuition[] }>('/platform/institutes?status=approved')
      .then(({ institutes }) => {
        if (live) setTuitions(institutes.sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch((err) => live && setError(describeError(err)));
    return () => {
      live = false;
    };
  }, [request]);

  const reversed = draft.from > draft.to && !!draft.to;
  return (
    <Card className="p-4">
      <form
        className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_10rem_10rem_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          onApply(draft);
        }}
      >
        <div className="col-span-2 min-w-0 space-y-1.5 lg:col-span-1">
          <Label htmlFor="analytics-tuition">Tuition</Label>
          <select
            id="analytics-tuition"
            className="h-11 w-full rounded-xl border-2 border-input bg-card px-3 text-sm"
            value={draft.tuition?.id ?? ''}
            onChange={(e) =>
              setDraft({ ...draft, tuition: tuitions.find((t) => t.id === e.target.value) })
            }
          >
            <option value="">All tuitions</option>
            {tuitions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.slug}
              </option>
            ))}
          </select>
        </div>
        {(['from', 'to'] as const).map((key) => (
          <div key={key} className="min-w-0 space-y-1.5">
            <Label htmlFor={`analytics-${key}`}>{key === 'from' ? 'From' : 'To'}</Label>
            <Input
              id={`analytics-${key}`}
              type="date"
              required
              max={today}
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              className="px-1 text-sm sm:px-3"
            />
          </div>
        ))}
        <div className="col-span-2 flex gap-2 lg:col-span-1">
          <Button type="submit" className="flex-1" disabled={reversed}>
            Apply filters
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              const defaults = defaultFilters();
              setDraft(defaults);
              onApply(defaults);
            }}
          >
            Reset
          </Button>
        </div>
      </form>
      {reversed && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          From must be on or before To.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          Could not load tuitions: {error}
        </p>
      )}
    </Card>
  );
}

export default function AnalyticsPage() {
  const [filters, setFilters] = useState(defaultFilters);
  const params = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.tuition) params.set('instituteId', filters.tuition.id);
  const query = params.toString();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Analytics</h1>
      <AnalyticsFilters onApply={setFilters} />
      <Report key={query} query={query} tuition={filters.tuition} />
    </div>
  );
}

function Report({ query, tuition }: { query: string; tuition: Tuition | undefined }) {
  const request = usePlatformRequest();
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    request<Analytics>(`/platform/analytics?${query}`)
      .then((result) => live && setData(result))
      .catch((err) => live && setError(describeError(err)));
    return () => {
      live = false;
    };
  }, [request, query, retry]);

  if (error)
    return (
      <div role="alert" className="space-y-3">
        <p className="text-sm text-destructive">{error}</p>
        <Button
          variant="outline"
          onClick={() => {
            setError('');
            setRetry((n) => n + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );
  if (!data)
    return (
      <Skeleton className="h-48 w-full rounded-xl" role="status" aria-label="Loading analytics" />
    );
  return <Results data={data} tuition={tuition} />;
}

function Results({ data, tuition }: { data: Analytics; tuition: Tuition | undefined }) {
  const months = data.months.map((m) => m.month);
  const h = data.headline;
  const maxSize = Math.max(0, ...data.bySize.map((s) => s.count));

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0" aria-live="polite">
          <h2 className="text-xl">{tuition?.name ?? 'All tuitions'}</h2>
          <p className="text-sm text-muted-foreground">
            {formatDate(data.from)} – {formatDate(data.to)} · IST
          </p>
        </div>
        <Button
          variant="outline"
          size="icon"
          className="shrink-0"
          aria-label="Download as CSV"
          onClick={() => downloadCsv(data, tuition)}
        >
          <Download className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Money received"
          value={formatMoney(h.revenue.value)}
          sub={percentChange(h.revenue.value, h.revenue.previous)}
        />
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
          sub={
            h.collected.share === null
              ? 'No bills due in this range'
              : `${formatMoney(h.collected.collected)} of ${formatMoney(h.collected.billed)}`
          }
        />
      </div>
      <p className="-mt-3 text-xs text-muted-foreground">
        Money received compared with {formatDate(data.previous.from)} –{' '}
        {formatDate(data.previous.to)}. Counts are as of {formatDate(data.to)}. Collection rate is
        based on bills due in this period.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4 md:col-span-2">
          <h2 className="font-medium">Billed and received</h2>
          <PairedBars
            months={months}
            a={data.months.map((m) => m.billed)}
            b={data.months.map((m) => m.received)}
            format={formatMoney}
            label="Money billed and received each month"
          />
          <div className="mt-1 flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-muted-foreground/40" /> Billed for the month
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-primary" /> Received in the month
            </span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-medium">Students</h2>
            <span className="text-sm text-muted-foreground">{h.students.value} at end</span>
          </div>
          <Line
            months={months}
            values={data.months.map((m) => m.students)}
            label="Students enrolled at the end of each interval"
          />
        </Card>
        <Card className="p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-medium">Tuitions</h2>
            <span className="text-sm text-muted-foreground">{h.tuitions.value} at end</span>
          </div>
          <Line
            months={months}
            values={data.months.map((m) => m.tuitions)}
            label="Approved tuitions at the end of each interval"
          />
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2 p-4">
          <h2 className="font-medium">Tuitions by size</h2>
          {data.bySize.map((s) => (
            <BarRow key={s.label} label={s.label} count={s.count} max={maxSize} />
          ))}
        </Card>
        <Card className="p-4">
          <h2 className="mb-1 font-medium">{tuition ? 'Tuition details' : 'Biggest tuitions'}</h2>
          {data.biggest.length === 0 && (
            <p className="text-sm text-muted-foreground">No students at the end of this period.</p>
          )}
          <div className="divide-y">
            {data.biggest.map((t) => (
              <Link
                key={t.id}
                href={`/platform/tuitions/${t.id}`}
                className="flex items-center justify-between gap-3 py-2 text-sm hover:underline"
              >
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
        <h2 id="usage-h" className="font-medium">
          Usage during this period
        </h2>
        <div className="grid grid-cols-3 gap-3">
          <Stat
            label="Classes held"
            value={data.usage.totals.classesHeld.toLocaleString('en-IN')}
          />
          <Stat
            label="Attendance marked"
            value={data.usage.totals.attendanceMarks.toLocaleString('en-IN')}
          />
          <Stat
            label="Payments recorded"
            value={data.usage.totals.paymentsRecorded.toLocaleString('en-IN')}
          />
        </div>
        <Card className="divide-y">
          <div className="grid grid-cols-[1fr_3.5rem_3.5rem_4.5rem] gap-x-2 px-4 py-2 text-xs text-muted-foreground">
            <span>{tuition ? 'Tuition' : 'Most active'}</span>
            <span className="text-right">Classes</span>
            <span className="text-right">Marks</span>
            <span className="text-right">Payments</span>
          </div>
          {data.usage.perTuition.map((u) => (
            <Link
              key={u.id}
              href={`/platform/tuitions/${u.id}`}
              className="grid grid-cols-[1fr_3.5rem_3.5rem_4.5rem] gap-x-2 px-4 py-2 text-sm hover:bg-accent"
            >
              <span className="min-w-0 truncate">{u.name}</span>
              <span className="text-right tabular-nums">{u.classesHeld}</span>
              <span className="text-right tabular-nums">{u.marks}</span>
              <span className="text-right tabular-nums">{u.payments}</span>
            </Link>
          ))}
        </Card>
      </section>

      <section aria-labelledby="quiet-h" className="space-y-2">
        <h2 id="quiet-h" className="font-medium">
          No attendance marked during this period
        </h2>
        <p className="text-sm text-muted-foreground">
          Includes active tuitions at least two weeks old on the end date.
        </p>
        {data.inactive.length === 0 ? (
          <p className="text-sm text-muted-foreground">No matching tuitions.</p>
        ) : (
          <Card className="divide-y">
            {data.inactive.map((t) => (
              <Link
                key={t.id}
                href={`/platform/tuitions/${t.id}`}
                className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-accent"
              >
                <span className="min-w-0 truncate">{t.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  {count(t.students, 'student')} ·{' '}
                  {t.lastMarked
                    ? `last marked ${new Date(t.lastMarked).toLocaleDateString('en-IN', { timeZone: PLATFORM_ZONE, day: 'numeric', month: 'short' })}`
                    : 'never marked'}
                </span>
              </Link>
            ))}
          </Card>
        )}
      </section>
    </>
  );
}
