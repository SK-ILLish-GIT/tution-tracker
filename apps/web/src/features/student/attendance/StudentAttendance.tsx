'use client';

import { addMonths, dateKey } from '@/lib/dates';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Ring } from '@/features/student/Ring';
import { describeError } from '@/lib/api';
import { formatSession, monthLabel } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

type Result = 'present' | 'absent' | 'cancelled';

interface Entry {
  batchId: string;
  sessionId: string;
  startsAt: string;
  day: string; // YYYY-MM-DD in the workspace timezone
  status: Result;
}

interface Data {
  streak: number;
  warnBelow: number;
  batches: { batchId: string; batchName: string; held: number; present: number }[];
  history: Entry[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ym = (day: string) => day.slice(0, 7);
// Percentage by month as a line. Months with no classes are skipped, not drawn as zero.
function Trend({ entries, warnBelow }: { entries: Entry[]; warnBelow: number }) {
  const { timeZone } = useAuth();
  const current = dateKey(timeZone).slice(0, 7);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(current, i - 5));
  const points = months.map((m) => {
    const rows = entries.filter((e) => ym(e.day) === m && e.status !== 'cancelled');
    const present = rows.filter((e) => e.status === 'present').length;
    return {
      m,
      held: rows.length,
      present,
      pct: rows.length ? Math.round((present / rows.length) * 100) : null,
    };
  });
  const have = points.filter((p) => p.pct !== null);
  const last = have[have.length - 1];
  const prev = have[have.length - 2];
  const W = 300;
  const H = 130;
  const x = (i: number) => 20 + (i * (W - 40)) / (months.length - 1);
  // Zoom the scale to the data (and the warning line) so ups and downs are visible.
  const lo = Math.max(
    0,
    Math.floor((Math.min(warnBelow, ...have.map((p) => p.pct!)) - 10) / 10) * 10,
  );
  const y = (pct: number) => 10 + ((100 - pct) / (100 - lo)) * (H - 30);
  const path = have
    .map((p, k) => `${k === 0 ? 'M' : 'L'}${x(points.indexOf(p))},${y(p.pct!)}`)
    .join(' ');
  const delta = last && prev ? last.pct! - prev.pct! : null;

  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-medium">Trend</h2>
        {delta !== null && delta !== 0 && (
          <span
            className={cn('text-xs font-medium', delta > 0 ? 'text-success' : 'text-destructive')}
          >
            {delta > 0 ? '▲' : '▼'} {Math.abs(delta)}% since last month
          </span>
        )}
      </div>
      {have.length < 2 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {have.length === 0
            ? 'Your trend appears once classes are marked.'
            : 'A trend needs classes in at least two months.'}
        </p>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="mt-2 w-full"
            role="img"
            aria-label={`Attendance by month: ${have.map((p) => `${MONTHS[Number(p.m.slice(5)) - 1]} ${p.pct}%`).join(', ')}`}
          >
            <line
              x1="20"
              x2={W - 20}
              y1={y(warnBelow)}
              y2={y(warnBelow)}
              stroke="hsl(var(--ui-border))"
              strokeDasharray="4 4"
            />
            <text x="20" y={y(warnBelow) + 11} fontSize="9" fill="hsl(var(--muted-foreground))">
              Warning level {warnBelow}%
            </text>
            <path
              d={path}
              fill="none"
              stroke="hsl(var(--primary))"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {points.map((p, i) =>
              p.pct === null ? null : (
                <circle
                  key={p.m}
                  cx={x(i)}
                  cy={y(p.pct)}
                  r={p === last ? 4.5 : 3}
                  fill="hsl(var(--primary))"
                />
              ),
            )}
            {points.map((p, i) => (
              <text
                key={p.m}
                x={x(i)}
                y={H - 4}
                textAnchor="middle"
                fontSize="10"
                fill="hsl(var(--muted-foreground))"
              >
                {MONTHS[Number(p.m.slice(5)) - 1]}
              </text>
            ))}
          </svg>
          {last && (
            <p className="text-sm text-muted-foreground">
              {MONTHS[Number(last.m.slice(5)) - 1]}:{' '}
              <b className="font-semibold text-foreground">{last.pct}%</b> · {last.present} of{' '}
              {last.held} classes
            </p>
          )}
        </>
      )}
    </Card>
  );
}

// One month, a square per day. Tap a day to see what happened.
function Calendar({ entries, batch }: { entries: Entry[]; batch: string }) {
  const { request, timeZone } = useAuth();
  const todayIso = dateKey(timeZone);
  const [month, setMonth] = useState(todayIso.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  const [older, setOlder] = useState<{ month: string; entries: Entry[] | null }>();
  const needsHistory = month < addMonths(todayIso.slice(0, 7), -5);
  useEffect(() => {
    if (!needsHistory) return;
    let current = true;
    request<Pick<Data, 'history'>>(`/me/attendance?month=${month}`)
      .then(({ history }) => {
        if (current) setOlder({ month, entries: history });
      })
      .catch(() => {
        if (current) setOlder({ month, entries: null });
      });
    return () => {
      current = false;
    };
  }, [month, needsHistory, request]);
  const history = needsHistory ? (older?.month === month ? older.entries : undefined) : entries;
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDay = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of history ?? []) {
      if (batch === 'all' || e.batchId === batch) map.set(e.day, [...(map.get(e.day) ?? []), e]);
    }
    return map;
  }, [history, batch]);
  const shift = (n: number) => {
    setMonth(addMonths(month, n));
    setPicked(null);
  };
  const resultOf = (list: Entry[]): Result =>
    list.some((e) => e.status === 'absent')
      ? 'absent'
      : list.some((e) => e.status === 'present')
        ? 'present'
        : 'cancelled';

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => shift(-1)}>
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <h2 className="font-medium">
          {monthLabel(month)}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next month"
          onClick={() => shift(1)}
          disabled={month >= todayIso.slice(0, 7)}
        >
          <ChevronRight className="h-5 w-5" />
        </Button>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1.5 text-center text-[11px] text-muted-foreground">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      {history === undefined ? (
        <Skeleton className="mt-1 h-48" />
      ) : history === null ? (
        <p role="alert">Could not load attendance for this month.</p>
      ) : (
        <div className="mt-1 grid grid-cols-7 gap-1.5">
          {Array.from({ length: lead }, (_, i) => (
            <span key={`l${i}`} />
          ))}
          {Array.from({ length: count }, (_, i) => {
            const day = `${month}-${String(i + 1).padStart(2, '0')}`;
            const list = byDay.get(day);
            const r = list ? resultOf(list) : null;
            return (
              <button
                key={day}
                type="button"
                disabled={!list}
                onClick={() => setPicked(picked === day ? null : day)}
                aria-label={`${day}${r ? `, ${r}` : ', no class'}`}
                aria-pressed={picked === day}
                className={cn(
                  'flex aspect-square items-center justify-center rounded-lg text-xs',
                  r === 'present' && 'bg-success text-primary-foreground',
                  r === 'absent' && 'bg-destructive text-destructive-foreground',
                  r === 'cancelled' && 'bg-muted-foreground/40 text-foreground',
                  !r && 'text-muted-foreground',
                  day === todayIso && !r && 'ring-1 ring-primary',
                  picked === day && 'ring-2 ring-foreground',
                )}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-success" /> Present
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-destructive" /> Absent
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-muted-foreground/40" /> Cancelled
        </span>
      </div>
      {picked && byDay.get(picked) && (
        <ul className="mt-3 divide-y rounded-xl border text-sm" aria-label={`Classes on ${picked}`}>
          {byDay.get(picked)!.map((e) => (
            <li key={e.sessionId} className="flex items-center justify-between px-3 py-2">
              <span>{formatSession(e.startsAt, timeZone)}</span>
              <Badge
                variant={
                  e.status === 'present'
                    ? 'secondary'
                    : e.status === 'absent'
                      ? 'destructive'
                      : 'outline'
                }
              >
                {e.status === 'present'
                  ? 'Present'
                  : e.status === 'absent'
                    ? 'Absent'
                    : 'Cancelled'}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function StudentAttendance() {
  const { request, timeZone } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [batch, setBatch] = useState<string>('all');
  const [more, setMore] = useState(false);

  useEffect(() => {
    request<Data>('/me/attendance')
      .then(setData)
      .catch((err) => toast.error(describeError(err)));
  }, [request]);

  const view = useMemo(() => {
    if (!data) return null;
    const entries = data.history.filter((e) => batch === 'all' || e.batchId === batch);
    const marked = entries.filter((e) => e.status !== 'cancelled');
    const present = marked.filter((e) => e.status === 'present').length;
    let streak = 0;
    for (const e of [...marked].reverse()) {
      if (e.status !== 'present') break;
      streak += 1;
    }
    const totals = data.batches.filter((b) => batch === 'all' || b.batchId === batch);
    const held = totals.reduce((n, b) => n + b.held, 0);
    const pres = totals.reduce((n, b) => n + b.present, 0);
    return {
      entries,
      recent: [...marked].reverse(),
      streak,
      held,
      present: pres,
      percent: held > 0 ? Math.round((pres / held) * 100) : null,
      sixMonthPresent: present,
    };
  }, [data, batch]);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl">Attendance</h1>

      {data === null || view === null ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : data.batches.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          You are not in any batch yet. Your teacher will add you.
        </Card>
      ) : (
        <>
          {data.batches.length > 1 && (
            <div
              className="flex gap-2 overflow-x-auto pb-1"
              role="group"
              aria-label="Show attendance for"
            >
              {[{ batchId: 'all', batchName: 'All' }, ...data.batches].map((b) => (
                <button
                  key={b.batchId}
                  type="button"
                  aria-pressed={batch === b.batchId}
                  onClick={() => {
                    setBatch(b.batchId);
                    setMore(false);
                  }}
                  className={cn(
                    'min-h-10 shrink-0 rounded-full border-2 px-3 py-1 text-sm font-bold',
                    batch === b.batchId
                      ? 'border-ink bg-skyblue'
                      : 'border-border bg-card text-muted-foreground',
                  )}
                >
                  {b.batchName}
                </button>
              ))}
            </div>
          )}

          <Card className="flex items-center gap-4 bg-lavender p-5">
            <Ring percent={view.percent} warnBelow={data.warnBelow} size={64} />
            <div className="min-w-0 flex-1">
              <div className="font-display text-xl font-semibold">
                {view.held === 0
                  ? 'No classes marked yet'
                  : `${view.present} of ${view.held} classes`}
              </div>
              {view.streak >= 2 && (
                <div className="text-xs font-medium text-primary">🔥 {view.streak} in a row</div>
              )}
            </div>
          </Card>

          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            <Trend entries={view.entries} warnBelow={data.warnBelow} />
            <Calendar entries={view.entries} batch={batch} />
          </div>

          <section aria-labelledby="recent-h" className="space-y-2">
            <h2 id="recent-h" className="text-xl">
              Recent classes
            </h2>
            {view.recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing yet.</p>
            ) : (
              <ul className="clay-card divide-y">
                {(more ? view.recent.slice(0, 40) : view.recent.slice(0, 5)).map((r) => (
                  <li
                    key={r.sessionId}
                    className="flex items-center justify-between px-4 py-2.5 text-sm"
                  >
                    <span>
                      {batch === 'all' && data.batches.length > 1 && (
                        <span className="block font-bold">
                          {data.batches.find((b) => b.batchId === r.batchId)?.batchName}
                        </span>
                      )}
                      {formatSession(r.startsAt, timeZone)}
                    </span>
                    <Badge variant={r.status === 'present' ? 'secondary' : 'destructive'}>
                      {r.status === 'present' ? 'Present' : 'Absent'}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            {view.recent.length > 5 && !more && (
              <Button variant="ghost" className="w-full" onClick={() => setMore(true)}>
                Show more
              </Button>
            )}
          </section>
          <p className="text-center text-xs text-muted-foreground">
            Cancelled classes are not counted.
          </p>
        </>
      )}
    </div>
  );
}
