'use client';

import { ChevronLeft, ChevronRight, Download, Plus } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

interface Item {
  id: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'held' | 'cancelled';
  cancelReason: string | null;
  present: number;
  enrolled: number;
  checkinOpen: boolean;
  awaiting: number;
}

interface Sheet {
  sessions: { id: string; day: string; time: string }[];
  students: {
    enrollmentId: string;
    fullName: string;
    marks: ('present' | 'absent' | null)[];
    percentage: number | null;
  }[];
}

const iso = (d: Date) => d.toLocaleDateString('en-CA');
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const when = (s: string) =>
  new Date(s).toLocaleString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

function MonthGrid({ batchId }: { batchId: string }) {
  const { request, download } = useAuth();
  const [month, setMonth] = useState(() => iso(new Date()).slice(0, 7));
  const [sheet, setSheet] = useState<Sheet | null>(null);

  useEffect(() => {
    setSheet(null);
    request<Sheet>(`/reports/attendance-sheet?batchId=${batchId}&month=${month}`)
      .then(setSheet)
      .catch((err) => toast.error(describeError(err)));
  }, [request, batchId, month]);

  const shift = (n: number) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y!, m! - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const label = new Date(`${month}-01T12:00:00`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => shift(-1)}>
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <span className="font-medium">{label}</span>
        <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => shift(1)}>
          <ChevronRight className="h-5 w-5" />
        </Button>
      </div>
      {sheet === null ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : sheet.sessions.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No classes this month.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-muted-foreground">
                <th className="sticky left-0 bg-card px-3 py-2 text-left font-medium">Student</th>
                {sheet.sessions.map((s) => (
                  <th key={s.id} className="px-1.5 py-2 font-medium">
                    {Number(s.day.slice(8))}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">%</th>
              </tr>
            </thead>
            <tbody>
              {sheet.students.map((st) => (
                <tr key={st.enrollmentId} className="border-t">
                  <td className="sticky left-0 whitespace-nowrap bg-card px-3 py-2 font-medium">
                    {st.fullName}
                  </td>
                  {st.marks.map((m, i) => (
                    <td key={i} className="px-1.5 py-2 text-center">
                      <span
                        role="img"
                        aria-label={m ?? 'not marked'}
                        className={cn(
                          'inline-block h-4 w-4 rounded',
                          m === 'present' && 'bg-success',
                          m === 'absent' && 'bg-destructive',
                          m === null && 'bg-muted',
                        )}
                      />
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right">
                    {st.percentage === null ? '–' : `${Math.round(st.percentage)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Button
        variant="outline"
        className="w-full"
        onClick={() =>
          download(
            `/reports/attendance-sheet?batchId=${batchId}&month=${month}&format=csv`,
            `attendance-${month}.csv`,
          ).catch((err) => toast.error(describeError(err)))
        }
      >
        <Download className="mr-2 h-4 w-4" /> Download CSV
      </Button>
    </div>
  );
}

// A batch's own classes: upcoming then past as a list, or the month as a grid. + adds an extra class.
export function BatchClassesTab({
  batchId,
  slug,
  canWrite,
  onChanged,
}: {
  batchId: string;
  slug: string;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const { request } = useAuth();
  const [view, setView] = useState<'list' | 'month'>('list');
  const [items, setItems] = useState<Item[] | null>(null);
  const [showAllPast, setShowAllPast] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const today = new Date();
    try {
      const r = await request<{ sessions: Item[] }>(
        `/sessions/range?batchId=${batchId}&from=${iso(addDays(today, -60))}&to=${iso(addDays(today, 30))}`,
      );
      setItems(r.sessions);
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request, batchId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function addExtra(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    try {
      await request(`/batches/${batchId}/sessions`, {
        body: {
          startsAt: new Date(`${v.date}T${v.time}`).toISOString(),
          durationMin: Number(v.durationMin),
        },
      });
      toast.success('Extra class added');
      setAdding(false);
      await load();
      onChanged();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  const now = Date.now();
  const isLive = (s: Item) =>
    s.status !== 'cancelled' &&
    (s.checkinOpen ||
      (s.status === 'scheduled' &&
        new Date(s.startsAt).getTime() <= now &&
        now < new Date(s.endsAt).getTime()));
  const upcoming = (items ?? []).filter(
    (s) => isLive(s) || (s.status !== 'held' && new Date(s.endsAt).getTime() >= now),
  );
  const past = (items ?? []).filter((s) => !upcoming.includes(s)).reverse();
  const pastShown = showAllPast ? past : past.slice(0, 8);

  const row = (s: Item) => {
    const live = isLive(s);
    return (
      <li key={s.id}>
        <Link
          href={`/${slug}/teacher/classes/${s.id}`}
          className={cn(
            'flex items-center gap-3 rounded-xl border px-3 py-3',
            live
              ? 'border-transparent bg-success text-primary-foreground ring-4 ring-success/25'
              : 'bg-card text-foreground hover:bg-accent',
          )}
        >
          <div className="min-w-0 flex-1">
            <div
              className={cn(
                'text-sm font-medium',
                s.status === 'cancelled' && 'text-muted-foreground line-through',
              )}
            >
              {when(s.startsAt)}
            </div>
            <div className={cn('text-xs', live ? 'opacity-90' : 'text-muted-foreground')}>
              {s.status === 'cancelled'
                ? (s.cancelReason ?? 'Cancelled')
                : live && s.checkinOpen
                  ? `Live · ${s.awaiting} of ${s.enrolled} checked in`
                  : live
                    ? 'Live · in progress'
                    : s.status === 'held'
                      ? `${s.present} of ${s.enrolled} present`
                      : new Date(s.endsAt).getTime() < now
                        ? 'Not marked'
                        : `${s.enrolled} students`}
            </div>
          </div>
          {s.status === 'cancelled' && <Badge variant="outline">Cancelled</Badge>}
          {!live && s.status === 'scheduled' && new Date(s.endsAt).getTime() < now && (
            <Badge variant="destructive">Not marked</Badge>
          )}
        </Link>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label="View"
        className="flex overflow-hidden rounded-lg border border-input text-sm"
      >
        {(['list', 'month'] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => setView(v)}
            className={cn(
              'flex-1 py-1.5 font-medium',
              view === v
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-accent/60',
            )}
          >
            {v === 'list' ? 'List' : 'Month grid'}
          </button>
        ))}
      </div>

      {view === 'month' ? (
        <MonthGrid batchId={batchId} />
      ) : items === null ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <>
          <section aria-labelledby="up-h" className="space-y-2">
            <h2 id="up-h" className="text-sm font-semibold text-muted-foreground">
              Upcoming
            </h2>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No upcoming classes. Set a weekly schedule in Details.
              </p>
            ) : (
              <ul className="space-y-2">{upcoming.map(row)}</ul>
            )}
          </section>
          <section aria-labelledby="past-h" className="space-y-2">
            <h2 id="past-h" className="text-sm font-semibold text-muted-foreground">
              Past
            </h2>
            {past.length === 0 ? (
              <p className="text-sm text-muted-foreground">No past classes yet.</p>
            ) : (
              <ul className="space-y-2">{pastShown.map(row)}</ul>
            )}
            {past.length > 8 && !showAllPast && (
              <Button variant="ghost" className="w-full" onClick={() => setShowAllPast(true)}>
                Show {past.length - 8} more
              </Button>
            )}
          </section>
        </>
      )}

      {canWrite && view === 'list' && (
        <Button
          size="icon"
          aria-label="Add an extra class"
          onClick={() => setAdding(true)}
          className="fixed bottom-20 right-4 z-20 h-14 w-14 rounded-full shadow-lg md:bottom-8 md:right-8"
        >
          <Plus className="h-6 w-6" />
        </Button>
      )}
      <Sheet open={adding} onOpenChange={setAdding}>
        <SheetContent side="bottom" className="mx-auto max-w-lg rounded-t-2xl">
          <SheetHeader>
            <SheetTitle>Extra class</SheetTitle>
            <SheetDescription>A one-off class for this batch.</SheetDescription>
          </SheetHeader>
          <form onSubmit={addExtra} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="xdate">Date</Label>
              <Input id="xdate" name="date" type="date" required defaultValue={iso(new Date())} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="xtime">Start time</Label>
                <Input id="xtime" name="time" type="time" required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="xdur">Minutes</Label>
                <Input
                  id="xdur"
                  name="durationMin"
                  type="number"
                  min={5}
                  max={480}
                  defaultValue={60}
                  required
                />
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'Saving…' : 'Add class'}
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
