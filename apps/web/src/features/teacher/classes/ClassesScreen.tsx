'use client';

import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { AddSheet } from './AddSheet';

interface Item {
  id: string;
  batchName: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'held' | 'cancelled';
  cancelReason: string | null;
  day: string;
  present: number;
  enrolled: number;
  checkinOpen: boolean;
  awaiting: number;
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s: string) => new Date(`${s}T12:00:00`);
const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const clock = (s: string) =>
  new Date(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

function weekOf(d: Date): Date[] {
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(monday);
    x.setDate(monday.getDate() + i);
    return x;
  });
}

// A week at a glance: pick a day to see its classes.
export function ClassesScreen() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const { request } = useAuth();
  const todayIso = iso(new Date());
  const raw = params.get('date');
  const selected = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : todayIso;
  const days = weekOf(parse(selected));
  const from = iso(days[0]!);
  const to = iso(days[6]!);

  const [items, setItems] = useState<Item[] | null>(null);
  const [holidays, setHolidays] = useState<
    { id: string; date: string; name: string; batchId: string | null }[]
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setItems(null);
    request<{ sessions: Item[] }>(`/sessions/range?from=${from}&to=${to}`)
      .then((r) => setItems(r.sessions))
      .catch((err) => setError(describeError(err)));
    request<{ holidays: typeof holidays }>(`/holidays?from=${from}`)
      .then((r) => setHolidays(r.holidays.filter((h) => h.date <= to)))
      .catch(() => undefined);
  }, [request, from, to, reload]);

  async function removeHoliday(id: string) {
    try {
      await request(`/holidays/${id}`, { method: 'DELETE' });
      toast.success('Holiday removed. Classes are back');
      setReload((n) => n + 1);
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  const go = (date: string) => router.push(`/${slug}/teacher/classes?date=${date}`);
  const shift = (n: number) => {
    const d = parse(selected);
    d.setDate(d.getDate() + n);
    go(iso(d));
  };
  const dayItems = (items ?? []).filter((i) => i.day === selected);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Classes</h1>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => shift(-7)}>
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => go(todayIso)}>
            Today
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next week" onClick={() => shift(7)}>
            <ChevronRight className="h-5 w-5" />
          </Button>
        </div>
      </div>

      <ol className="flex gap-1" aria-label="Week">
        {days.map((d) => {
          const key = iso(d);
          const count = (items ?? []).filter(
            (i) => i.day === key && i.status !== 'cancelled',
          ).length;
          return (
            <li key={key} className="flex-1">
              <button
                onClick={() => go(key)}
                aria-current={key === selected ? 'date' : undefined}
                className={cn(
                  'flex w-full flex-col items-center gap-1 rounded-xl py-2 text-xs text-muted-foreground hover:bg-accent',
                  key === selected && 'bg-accent text-accent-foreground',
                  key === todayIso && 'ring-1 ring-primary',
                )}
              >
                <span>{LETTERS[d.getDay()]}</span>
                <span className="text-sm font-semibold text-foreground">{d.getDate()}</span>
                <span className="text-[10px]">
                  {items === null
                    ? ' '
                    : count > 0
                      ? `${count} class${count > 1 ? 'es' : ''}`
                      : ' '}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <h2 className="font-semibold">
        {parse(selected).toLocaleDateString('en-IN', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
      </h2>
      {holidays
        .filter((h) => h.date === selected)
        .map((h) => (
          <div
            key={h.id}
            className="flex items-center justify-between rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground"
          >
            <span>
              Holiday: {h.name} · {h.batchId ? 'one batch' : 'all batches'}
            </span>
            <Button variant="ghost" size="sm" onClick={() => removeHoliday(h.id)}>
              Remove
            </Button>
          </div>
        ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {items === null ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : dayItems.length === 0 ? (
        <p className="text-sm text-muted-foreground">No classes on this day.</p>
      ) : (
        <ul className="space-y-2">
          {dayItems.map((s) => {
            const now = Date.now();
            const live =
              s.status !== 'cancelled' &&
              (s.checkinOpen ||
                (s.status === 'scheduled' &&
                  new Date(s.startsAt).getTime() <= now &&
                  now < new Date(s.endsAt).getTime()));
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
                  <div className="w-20 text-sm font-medium">{clock(s.startsAt)}</div>
                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        'font-medium',
                        s.status === 'cancelled' && 'line-through text-muted-foreground',
                      )}
                    >
                      {s.batchName}
                    </div>
                    <div className={cn('text-xs', live ? 'opacity-90' : 'text-muted-foreground')}>
                      {s.status === 'cancelled'
                        ? (s.cancelReason ?? 'Cancelled')
                        : live && s.checkinOpen
                          ? `${s.awaiting} of ${s.enrolled} checked in`
                          : live
                            ? `In progress · ${s.enrolled} students`
                            : s.status === 'held'
                              ? `${s.present} of ${s.enrolled} present`
                              : `${s.enrolled} students`}
                    </div>
                  </div>
                  {live && (
                    <span className="flex items-center gap-2 text-xs font-semibold">
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
                      </span>
                      Live
                    </span>
                  )}
                  {!live && s.status === 'held' && <Badge variant="secondary">Marked</Badge>}
                  {s.status === 'cancelled' && <Badge variant="outline">Cancelled</Badge>}
                  {!live && s.status === 'scheduled' && new Date(s.endsAt).getTime() < now && (
                    <Badge variant="destructive">Not marked</Badge>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        size="icon"
        aria-label="Add class or holiday"
        onClick={() => setAdding(true)}
        className="fixed bottom-20 right-4 z-20 h-14 w-14 rounded-full shadow-lg md:bottom-8 md:right-8"
      >
        <Plus className="h-6 w-6" />
      </Button>
      <AddSheet
        open={adding}
        onOpenChange={setAdding}
        date={selected}
        onDone={() => setReload((n) => n + 1)}
      />
    </div>
  );
}
