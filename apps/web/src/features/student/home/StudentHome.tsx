'use client';

import { clock, weekdayTime } from '@/lib/dates';
import {
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  Flame,
  MessageCircle,
  Phone,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { OtpBoxes } from '@/components/OtpBoxes';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useBatches } from '@/features/shared/useBatches';
import { Ring } from '@/features/student/Ring';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney, scheduleText } from '@/lib/format';
import { cn } from '@/lib/utils';

interface TodayClass {
  id: string;
  batchName: string;
  startsAt: string;
  status: string;
  checkinOpen: boolean;
  myStatus: 'present' | 'absent' | null;
  myConfirmed: boolean | null;
}

interface Attendance {
  streak: number;
  warnBelow: number;
  teacher: { name: string | null; phone: string | null };
  batches: { batchId: string; batchName: string; held: number; present: number }[];
}

interface Invoice {
  id: string;
  amountDue: number;
  remaining: number;
  dueDate: string;
  daysUntilDue: number;
  status: string;
  overdue: boolean;
  pendingClaim: { id: string } | null;
}

const shortDate = (d: string) =>
  new Date(d).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const digits = (p: string) => p.replace(/\D/g, '');

function countdown(iso: string, now: number): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (mins < 60) return `in ${Math.max(1, mins)} min`;
  const h = Math.floor(mins / 60);
  return `in ${h} h${mins % 60 ? ` ${mins % 60} min` : ''}`;
}

// The slot at the top: the code boxes while check-in is open, otherwise the next class.
function Hero({
  cls,
  upcoming,
  doneToday,
  laterText,
  onCheckedIn,
}: {
  cls: TodayClass | null;
  upcoming: TodayClass | null;
  doneToday: TodayClass | null;
  laterText: string | null;
  onCheckedIn: () => void;
}) {
  const { request, timeZone } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const now = Date.now();

  async function submit(c: string) {
    if (!cls || c.length !== 6) return;
    setBusy(true);
    try {
      await request(`/sessions/${cls.id}/checkin`, { body: { code: c } });
      toast.success('You’re checked in');
      setCode('');
      onCheckedIn();
    } catch (err) {
      toast.error(describeError(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  if (cls && cls.myStatus === null) {
    return (
      <section
        aria-label="Check in"
        className="clay-panel flex h-full flex-col justify-center gap-5 bg-mint p-4"
      >
        <div>
          <div className="text-xs font-medium opacity-90">Live now</div>
          <h2 className="text-2xl">{cls.batchName}</h2>
          <div className="text-xs opacity-90">Enter the code your teacher is showing</div>
        </div>
        <OtpBoxes
          label="Check-in code"
          value={code}
          disabled={busy}
          onChange={(v) => {
            setCode(v);
            if (v.length === 6) void submit(v);
          }}
        />
      </section>
    );
  }
  if (cls) {
    return (
      <section className="clay-panel flex h-full flex-col justify-center bg-mint p-5">
        <div className="flex items-center gap-2 text-lg font-semibold">
          <Check className="h-5 w-5" aria-hidden /> You’re in
        </div>
        <div className="text-sm opacity-90">
          {cls.batchName}.{' '}
          {cls.myConfirmed ? 'Marked present.' : 'Waiting for your teacher to approve.'}
        </div>
      </section>
    );
  }
  if (upcoming) {
    return (
      <section className="clay-panel flex h-full flex-col justify-between gap-4 bg-skyblue p-5">
        <div className="flex justify-between text-sm font-bold">
          <span>Next class</span>
          <span>{countdown(upcoming.startsAt, now)}</span>
        </div>
        <div>
          <h2 className="text-2xl">{upcoming.batchName}</h2>
          <div className="text-sm opacity-90">{clock(upcoming.startsAt, timeZone)}</div>
        </div>
        <div className="text-xs opacity-90">
          The code boxes appear here when your teacher starts check-in.
        </div>
      </section>
    );
  }
  return (
    <div className="clay-panel flex h-full items-center gap-4 bg-lavender p-5">
      <span className="clay-icon -rotate-6 bg-peach">
        <CalendarDays aria-hidden />
      </span>
      <div>
        {doneToday ? (
          <>
            <h2 className="text-xl">
              {doneToday.myStatus === 'present'
                ? 'You were present today ✓'
                : 'Today’s classes are over'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{doneToday.batchName}</p>
          </>
        ) : (
          <h2 className="text-xl">No classes today</h2>
        )}
        {laterText && <p className="mt-1 text-sm text-muted-foreground">{laterText}</p>}
      </div>
    </div>
  );
}

// Student home: what's happening in class right now, how attendance is going, what's owed, and
// who to call.
export function StudentHome({ name }: { name: string }) {
  const { slug } = useParams<{ slug: string }>();
  const { request, timeZone } = useAuth();
  const base = `/${slug}/student`;
  const { batches, nextClass } = useBatches();
  const [today, setToday] = useState<TodayClass[] | null>(null);
  const [att, setAtt] = useState<Attendance | null>(null);
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);

  const load = useCallback(async () => {
    try {
      const [t, a, f] = await Promise.all([
        request<{ today: TodayClass[] }>('/sessions/today'),
        request<Attendance>('/me/attendance'),
        request<{ invoices: Invoice[] }>('/me/invoices'),
      ]);
      setToday(t.today);
      setAtt(a);
      setInvoices(f.invoices);
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);

  // While a class has check-in open, keep looking so the card changes when the teacher approves.
  const open = (today ?? []).some((c) => c.checkinOpen);
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [open, load]);

  const now = Date.now();
  const live = (today ?? []).find((c) => c.status !== 'cancelled' && c.checkinOpen) ?? null;
  const upcoming =
    (today ?? []).find((c) => c.status === 'scheduled' && new Date(c.startsAt).getTime() > now) ??
    null;
  const doneToday = [...(today ?? [])].reverse().find((c) => c.status === 'held') ?? null;
  const later = Object.entries(nextClass)
    .filter((e): e is [string, string] => !!e[1])
    .sort((a, b) => a[1].localeCompare(b[1]))[0];
  const laterText =
    !live && !upcoming && later
      ? `Next: ${batches?.find((b) => b.id === later[0])?.name ?? 'class'}, ${weekdayTime(later[1], timeZone, 'long')}`
      : null;

  const held = (att?.batches ?? []).reduce((n, b) => n + b.held, 0);
  const present = (att?.batches ?? []).reduce((n, b) => n + b.present, 0);
  const percent = held > 0 ? Math.round((present / held) * 100) : null;

  const open$ = (invoices ?? []).filter((i) =>
    ['due', 'partially_paid', 'pending_approval'].includes(i.status),
  );
  const next = [...open$].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const owed = open$.reduce((n, i) => n + i.remaining, 0);
  const overdue = open$.some((i) => i.overdue);
  const daysLeft = next?.daysUntilDue ?? 99;
  const waiting = open$.some((i) => i.pendingClaim);
  const tone = overdue ? 'bg-peach' : daysLeft <= 3 ? 'bg-amber-100 dark:bg-amber-950' : 'bg-mint';

  const loading = today === null || att === null || invoices === null;
  const phone = att?.teacher.phone;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <header className="lg:col-span-2">
        <p className="text-sm font-bold text-muted-foreground">
          {new Date().toLocaleDateString('en-IN', {
            timeZone,
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })}
        </p>
        <h1 className="mt-1 text-3xl lg:text-4xl">Hi, {name.split(' ')[0]}</h1>
      </header>

      <div className="min-h-32 lg:row-span-2">
        {loading ? (
          <Skeleton className="h-full w-full rounded-2xl" />
        ) : (
          <Hero
            cls={live}
            upcoming={upcoming}
            doneToday={doneToday}
            laterText={laterText}
            onCheckedIn={() => void load()}
          />
        )}
      </div>

      <div className="min-h-24">
        {loading ? (
          <Skeleton className="h-full w-full rounded-xl" />
        ) : (
          <Link href={`${base}/attendance`} className="block h-full">
            <Card className="flex h-full items-center gap-4 p-4 hover:bg-accent">
              <Ring percent={percent} warnBelow={att?.warnBelow} />
              <div className="min-w-0 flex-1">
                <h2 className="text-lg">Attendance</h2>
                <div className="text-xs text-muted-foreground">
                  {held === 0 ? 'No classes marked yet' : `${present} of ${held} classes`}
                </div>
                {att && att.streak >= 2 && (
                  <div className="mt-0.5 flex items-center gap-1 text-xs font-bold text-primary">
                    <Flame className="h-4 w-4" aria-hidden /> {att.streak} in a row
                  </div>
                )}
              </div>
              <ChevronRight className="h-5 w-5" aria-hidden />
            </Card>
          </Link>
        )}
      </div>

      <div className="min-h-20">
        {loading ? (
          <Skeleton className="h-full w-full rounded-xl" />
        ) : (
          <Link
            href={`${base}/fees`}
            className={cn('clay-card flex h-full items-center gap-4 p-4 hover:bg-accent', tone)}
          >
            <span className="clay-icon bg-card">
              <Wallet aria-hidden />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              {open$.length === 0 ? (
                <span className="text-sm font-medium">Fees: all paid ✓</span>
              ) : (
                <>
                  <span className="font-bold">
                    {formatMoney(owed)} {overdue ? 'overdue' : `due ${shortDate(next!.dueDate)}`}
                  </span>
                  <span className="text-xs opacity-90">
                    {waiting
                      ? 'Your payment is waiting for your teacher to confirm'
                      : 'Tap to see fees or tell your teacher you paid'}
                  </span>
                </>
              )}
            </div>
            <ChevronRight className="h-5 w-5" aria-hidden />
          </Link>
        )}
      </div>

      <section aria-labelledby="my-batches" className="mt-2 lg:col-span-2">
        <h2 id="my-batches" className="mb-3 text-xl">
          Your batches
        </h2>
        {batches === null ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : batches.length === 0 ? (
          <Card className="p-5 text-sm text-muted-foreground">
            You are not in any batch yet. Your teacher will add you.
          </Card>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {batches.map((b) => (
              <li key={b.id}>
                <Card className="h-full p-5">
                  <h3 className="mb-3 flex items-center gap-3 text-lg">
                    <span className="clay-icon h-10 w-10 rounded-xl bg-skyblue">
                      <BookOpen className="h-5 w-5" aria-hidden />
                    </span>
                    {b.name}
                  </h3>
                  <div className="text-xs text-muted-foreground">
                    {scheduleText(b.schedule)}
                    {b.location ? ` · ${b.location}` : ''}
                  </div>
                  <div className="mt-1 text-sm font-bold">
                    {nextClass[b.id]
                      ? `Next: ${weekdayTime(nextClass[b.id]!, timeZone)}`
                      : 'No upcoming class'}
                  </div>
                  {phone && (
                    <div className="mt-3 flex gap-2">
                      <Button asChild variant="secondary" size="sm">
                        <a href={`tel:${phone}`}>
                          <Phone className="mr-1.5 h-4 w-4" aria-hidden /> Call
                        </a>
                      </Button>
                      <Button asChild variant="secondary" size="sm">
                        <a href={`https://wa.me/${digits(phone)}`} target="_blank" rel="noreferrer">
                          <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden /> WhatsApp
                        </a>
                      </Button>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
