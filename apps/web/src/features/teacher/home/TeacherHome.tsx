'use client';

import { AlertCircle, ChevronRight, ClipboardList, Receipt } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney, WEEKDAYS } from '@/lib/format';
import { HeroCard } from './HeroCard';
import { WeekStrip } from './WeekStrip';
import { cn } from '@/lib/utils';
import { useBatches } from '@/features/shared/useBatches';

interface TodayClass {
  id: string;
  batchName: string;
  startsAt: string;
  endsAt: string;
  status: string;
  checkinOpen: boolean;
  present: number;
  absent: number;
  awaitingApproval: number;
  enrolled: number;
}

interface Unmarked {
  id: string;
  batchName: string;
  startsAt: string;
}

export function TeacherHome({ name }: { name: string }) {
  const { slug } = useParams<{ slug: string }>();
  const { request } = useAuth();
  const { batches, nextClass, error: batchError } = useBatches();
  const todayIso = new Date().toLocaleDateString('en-CA');
  const [selected, setSelected] = useState(todayIso);
  const [otherDay, setOtherDay] = useState<TodayClass[] | null>(null);
  const [today, setToday] = useState<TodayClass[] | null>(null);
  const [unmarked, setUnmarked] = useState<Unmarked[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fees, setFees] = useState<{
    outstanding: number;
    collectedThisMonth: number;
    pendingClaims: number;
  } | null>(null);

  const [seriousPct, setSeriousPct] = useState(50);
  const [lowAttendance, setLowAttendance] = useState<
    {
      studentId: string;
      batchId: string;
      fullName: string;
      batchName: string;
      present: number;
      absent: number;
      percentage: number;
    }[]
  >([]);

  useEffect(() => {
    request<{ students: typeof lowAttendance; seriousThreshold: number | null }>(
      '/reports/low-attendance',
    )
      .then((r) => {
        setLowAttendance(r.students);
        if (r.seriousThreshold !== null) setSeriousPct(r.seriousThreshold);
      })
      .catch((err) => setError(describeError(err)));
  }, [request]);

  useEffect(() => {
    request<NonNullable<typeof fees>>('/reports/fees/summary')
      .then(setFees)
      .catch((err) => setError(describeError(err)));
  }, [request]);

  // Another day picked in the week strip: load just that day's classes.
  useEffect(() => {
    if (selected === todayIso) return;
    setOtherDay(null);
    request<{ sessions: (TodayClass & { cancelReason: string | null })[] }>(
      `/sessions/range?from=${selected}&to=${selected}`,
    )
      .then((r) =>
        setOtherDay(
          r.sessions.map((x) => ({ ...x, checkinOpen: false, awaitingApproval: 0, absent: 0 })),
        ),
      )
      .catch((err) => setError(describeError(err)));
  }, [request, selected, todayIso]);

  useEffect(() => {
    request<{ today: TodayClass[]; unmarked?: Unmarked[] }>('/sessions/today')
      .then((r) => {
        setToday(r.today);
        setUnmarked(r.unmarked ?? []);
      })
      .catch((err) => setError(describeError(err)));
  }, [request]);

  const base = `/${slug}/teacher`;
  const now = Date.now();
  const todayDate = new Date(now);
  const list = selected === todayIso ? today : otherDay;
  const hero = today?.find((s) => s.status === 'scheduled') ?? null;
  const classWeekdays = new Set((batches ?? []).flatMap((b) => b.schedule.map((r) => r.weekday)));
  const attention: { icon: typeof Receipt; tone: string; text: string; href: string }[] = [];
  if (fees && fees.pendingClaims > 0)
    attention.push({
      icon: Receipt,
      tone: 'text-warning',
      text: `${fees.pendingClaims} payment request${fees.pendingClaims > 1 ? 's' : ''} waiting`,
      href: `${base}/fees`,
    });
  // One row per batch, so a big class with many absentees stays a single line.
  const lowByBatch = new Map<string, { batchId: string; batchName: string; count: number }>();
  for (const s of lowAttendance) {
    if (s.percentage >= seriousPct) continue;
    const row = lowByBatch.get(s.batchId) ?? {
      batchId: s.batchId,
      batchName: s.batchName,
      count: 0,
    };
    row.count += 1;
    lowByBatch.set(s.batchId, row);
  }
  for (const b of lowByBatch.values())
    attention.push({
      icon: AlertCircle,
      tone: 'text-destructive',
      text: `${b.count} student${b.count > 1 ? 's' : ''} in ${b.batchName} ${b.count > 1 ? 'have' : 'has'} attendance below ${seriousPct}%`,
      href: `${base}/batches/${b.batchId}`,
    });
  if (unmarked.length > 0)
    attention.push({
      icon: ClipboardList,
      tone: 'text-muted-foreground',
      text: `${unmarked.length} past class${unmarked.length > 1 ? 'es' : ''} not marked`,
      href: `${base}/classes/${unmarked[0]!.id}`,
    });

  const nextLater = Object.entries(nextClass)
    .filter((e): e is [string, string] => !!e[1])
    .sort((a, b) => a[1].localeCompare(b[1]))[0];
  const laterBatch = batches?.find((b) => b.id === nextLater?.[0]);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm text-muted-foreground">
          {todayDate.toLocaleDateString('en-IN', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })}
        </p>
        <h1 className="text-2xl font-semibold">
          {todayDate.getHours() < 12
            ? 'Good morning'
            : todayDate.getHours() < 17
              ? 'Good afternoon'
              : 'Good evening'}
          , {name}
        </h1>
      </header>
      <FormError message={error ?? batchError} />

      <WeekStrip
        classWeekdays={classWeekdays}
        today={todayDate}
        selected={selected}
        onSelect={setSelected}
      />

      <div className="h-44">
        {today === null || batches === null ? (
          <Skeleton className="h-full w-full rounded-2xl" />
        ) : batches.length === 0 ? (
          <Card className="flex h-full flex-col justify-center p-5">
            <h2 className="font-semibold">Let’s get you started 🎉</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Create your first batch, then share your signup link so students can join.
            </p>
            <Link
              href={`${base}/batches`}
              className="mt-3 inline-block text-sm font-medium text-primary"
            >
              Create a batch
            </Link>
          </Card>
        ) : hero ? (
          <HeroCard cls={hero} base={base} now={now} />
        ) : (
          <Card className="flex h-full flex-col justify-center p-5">
            <h2 className="font-semibold">
              {today.length > 0 ? 'All of today’s classes are done 👏' : 'No classes today'}
            </h2>
            {nextLater && laterBatch && (
              <p className="mt-1 text-sm text-muted-foreground">
                Next up: {laterBatch.name},{' '}
                {new Date(nextLater[1]).toLocaleString('en-IN', {
                  weekday: 'long',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </p>
            )}
          </Card>
        )}
      </div>

      {
        <section aria-labelledby="today-heading">
          <h2 id="today-heading" className="mb-2 font-semibold">
            {selected === todayIso
              ? 'Today'
              : new Date(`${selected}T12:00:00`).toLocaleDateString('en-IN', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
          </h2>
          <div className="h-[10.5rem] overflow-y-auto rounded-xl border bg-card p-1">
            {list === null ? (
              <Skeleton className="h-full w-full rounded-lg" />
            ) : list.length === 0 ? (
              <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
                No classes on this day.
              </p>
            ) : (
              <ol className="space-y-1">
                {list.map((s) => {
                  const done = s.status === 'held';
                  const cancelled = s.status === 'cancelled';
                  return (
                    <li key={s.id}>
                      <Link
                        href={`${base}/classes/${s.id}`}
                        className="flex items-center gap-3 rounded-xl px-2 py-2 text-foreground hover:bg-accent"
                      >
                        <span
                          className={cn(
                            'h-2.5 w-2.5 shrink-0 rounded-full border-2',
                            done
                              ? 'border-success bg-success'
                              : cancelled
                                ? 'border-muted-foreground'
                                : 'border-primary',
                          )}
                          aria-hidden
                        />
                        <span
                          className={cn(
                            'flex-1 text-sm',
                            cancelled && 'text-muted-foreground line-through',
                          )}
                        >
                          {new Date(s.startsAt).toLocaleTimeString('en-IN', {
                            hour: 'numeric',
                            minute: '2-digit',
                          })}{' '}
                          · {s.batchName}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {cancelled
                            ? 'Cancelled'
                            : done
                              ? `${s.present} of ${s.enrolled} present`
                              : s.checkinOpen
                                ? 'Check-in open'
                                : s.status === 'scheduled' && new Date(s.startsAt).getTime() < now
                                  ? 'Not marked'
                                  : `${s.enrolled} students`}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </section>
      }

      {
        <section aria-labelledby="fees-heading">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="fees-heading" className="font-semibold">
              Fees this month
            </h2>
            <Link href={`${base}/fees`} className="text-sm font-medium text-primary">
              Open fees
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {!fees ? (
              <>
                <Skeleton className="h-[5.75rem] rounded-xl" />
                <Skeleton className="h-[5.75rem] rounded-xl" />
              </>
            ) : (
              <>
                <Card className="p-4">
                  <div className="text-xs text-muted-foreground">To collect</div>
                  <div className="text-xl font-semibold">{formatMoney(fees.outstanding)}</div>
                </Card>
                <Card className="p-4">
                  <div className="text-xs text-muted-foreground">Collected</div>
                  <div className="text-xl font-semibold">
                    {formatMoney(fees.collectedThisMonth)}
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-muted" aria-hidden>
                    <div
                      className="h-1.5 rounded-full bg-success"
                      style={{
                        width: `${Math.min(100, Math.round((fees.collectedThisMonth / Math.max(1, fees.collectedThisMonth + fees.outstanding)) * 100))}%`,
                      }}
                    />
                  </div>
                </Card>
              </>
            )}
          </div>
        </section>
      }

      {batches && batches.length > 0 && (
        <section aria-labelledby="batches-heading">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="batches-heading" className="font-semibold">
              Your batches
            </h2>
            <Link href={`${base}/batches`} className="text-sm font-medium text-primary">
              See all
            </Link>
          </div>
          <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0">
            {batches.map((b) => (
              <li key={b.id} className="min-w-[200px] snap-start md:min-w-0">
                <Link
                  href={`${base}/batches/${b.id}`}
                  className="block h-full rounded-xl border bg-card p-3 text-foreground hover:bg-accent"
                >
                  <div className="font-medium">{b.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {b.activeStudents} students ·{' '}
                    {Array.from(
                      new Set(b.schedule.map((r) => WEEKDAYS[r.weekday]?.slice(0, 3))),
                    ).join(', ')}
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    {nextClass[b.id]
                      ? `Next: ${new Date(nextClass[b.id]!).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
                      : 'No upcoming class'}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="attention-heading">
        <h2 id="attention-heading" className="mb-2 font-semibold">
          Needs attention{attention.length > 0 ? ` · ${attention.length}` : ''}
        </h2>
        <div className="h-40 overflow-y-auto">
          {attention.length === 0 ? (
            <p className="flex h-full items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
              All clear 🎉
            </p>
          ) : (
            <ul className="space-y-2">
              {attention.map((a) => (
                <li key={a.text}>
                  <Link
                    href={a.href}
                    className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3 text-sm text-foreground hover:bg-accent"
                  >
                    <a.icon className={cn('h-5 w-5 shrink-0', a.tone)} aria-hidden />
                    <span className="flex-1">{a.text}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
