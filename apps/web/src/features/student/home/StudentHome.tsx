'use client';

import { Check, MessageCircle, Phone } from 'lucide-react';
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
  status: string;
  overdue: boolean;
  pendingClaim: { id: string } | null;
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const shortDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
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
  const { request } = useAuth();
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
        className="flex h-full flex-col justify-between rounded-2xl bg-success p-4 text-primary-foreground"
      >
        <div>
          <div className="text-xs font-medium opacity-90">Live now</div>
          <div className="text-lg font-semibold leading-tight">{cls.batchName}</div>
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
      <section className="flex h-full flex-col justify-center rounded-2xl bg-success p-5 text-primary-foreground">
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
      <section className="flex h-full flex-col justify-between rounded-2xl bg-primary p-5 text-primary-foreground">
        <div className="flex justify-between text-xs font-medium opacity-90">
          <span>Next class</span>
          <span>{countdown(upcoming.startsAt, now)}</span>
        </div>
        <div>
          <div className="text-xl font-semibold">{upcoming.batchName}</div>
          <div className="text-sm opacity-90">{clock(upcoming.startsAt)}</div>
        </div>
        <div className="text-xs opacity-90">
          The code boxes appear here when your teacher starts check-in.
        </div>
      </section>
    );
  }
  return (
    <Card className="flex h-full flex-col justify-center p-5">
      {doneToday ? (
        <>
          <h2 className="font-semibold">
            {doneToday.myStatus === 'present'
              ? 'You were present today ✓'
              : 'Today’s classes are over'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{doneToday.batchName}</p>
        </>
      ) : (
        <h2 className="font-semibold">No classes today</h2>
      )}
      {laterText && <p className="mt-1 text-sm text-muted-foreground">{laterText}</p>}
    </Card>
  );
}

// Student home: what's happening in class right now, how attendance is going, what's owed, and
// who to call.
export function StudentHome({ name }: { name: string }) {
  const { slug } = useParams<{ slug: string }>();
  const { request } = useAuth();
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
      ? `Next: ${batches?.find((b) => b.id === later[0])?.name ?? 'class'}, ${new Date(later[1]).toLocaleString('en-IN', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`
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
  const daysLeft = next
    ? Math.round((new Date(`${next.dueDate}T00:00:00`).getTime() - now) / 86400000)
    : 99;
  const waiting = open$.some((i) => i.pendingClaim);
  const tone = overdue
    ? 'bg-destructive/10 text-destructive'
    : daysLeft <= 3
      ? 'bg-warning/10 text-warning'
      : 'bg-muted text-foreground';

  const loading = today === null || att === null || invoices === null;
  const phone = att?.teacher.phone;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-muted-foreground">
          {new Date().toLocaleDateString('en-IN', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })}
        </p>
        <h1 className="text-2xl font-semibold">Hi, {name.split(' ')[0]}</h1>
      </header>

      <div className="h-44">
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

      <div className="h-[5.5rem]">
        {loading ? (
          <Skeleton className="h-full w-full rounded-xl" />
        ) : (
          <Link href={`${base}/attendance`} className="block h-full">
            <Card className="flex h-full items-center gap-4 p-4 hover:bg-accent">
              <Ring percent={percent} warnBelow={att?.warnBelow} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">Attendance</div>
                <div className="text-xs text-muted-foreground">
                  {held === 0 ? 'No classes marked yet' : `${present} of ${held} classes`}
                </div>
                {att && att.streak >= 2 && (
                  <div className="mt-0.5 text-xs font-medium text-primary">
                    🔥 {att.streak} in a row
                  </div>
                )}
              </div>
            </Card>
          </Link>
        )}
      </div>

      <div className="h-[4.5rem]">
        {loading ? (
          <Skeleton className="h-full w-full rounded-xl" />
        ) : (
          <Link
            href={`${base}/fees`}
            className={cn('flex h-full flex-col justify-center rounded-xl px-4', tone)}
          >
            {open$.length === 0 ? (
              <span className="text-sm font-medium">Fees: all paid ✓</span>
            ) : (
              <>
                <span className="text-sm font-semibold">
                  {formatMoney(owed)} {overdue ? 'overdue' : `due ${shortDate(next!.dueDate)}`}
                </span>
                <span className="text-xs opacity-90">
                  {waiting
                    ? 'Your payment is waiting for your teacher to confirm'
                    : 'Tap to see fees or tell your teacher you paid'}
                </span>
              </>
            )}
          </Link>
        )}
      </div>

      <section aria-labelledby="my-batches">
        <h2 id="my-batches" className="mb-2 font-semibold">
          Your batches
        </h2>
        {batches === null ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : batches.length === 0 ? (
          <Card className="p-5 text-sm text-muted-foreground">
            You are not in any batch yet. Your teacher will add you.
          </Card>
        ) : (
          <ul className="space-y-3">
            {batches.map((b) => (
              <li key={b.id}>
                <Card className="p-4">
                  <div className="font-medium">{b.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {scheduleText(b.schedule)}
                    {b.location ? ` · ${b.location}` : ''}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {nextClass[b.id]
                      ? `Next: ${new Date(nextClass[b.id]!).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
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
