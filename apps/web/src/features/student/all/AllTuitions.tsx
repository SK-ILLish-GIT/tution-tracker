'use client';

import { clock } from '@/lib/dates';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatMoney, invoiceTitle } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Overview {
  tuitions: { slug: string; name: string; current: boolean }[];
  today: {
    slug: string;
    tuition: string;
    id: string;
    batchName: string;
    startsAt: string;
    timezone: string;
    status: string;
    checkinOpen: boolean;
    myStatus: 'present' | 'absent' | null;
  }[];
  fees: {
    slug: string;
    tuition: string;
    id: string;
    batchName: string;
    kind: string;
    period: string | null;
    remaining: number;
    dueDate: string;
    status: string;
    overdue: boolean;
  }[];
}

// One colour strip per tuition, so a glance tells which class belongs to which.
const STRIPS = ['border-l-primary', 'border-l-success', 'border-l-warning', 'border-l-destructive'];

// Today's classes and what is owed, from every tuition the student is in.
export function AllTuitions() {
  const router = useRouter();
  const { request, switchTuition, timeZone } = useAuth();
  const [data, setData] = useState<Overview | null>(null);

  useEffect(() => {
    request<Overview>('/me/overview')
      .then(setData)
      .catch((err) => toast.error(describeError(err)));
  }, [request]);

  const strip = (slug: string) =>
    STRIPS[
      Math.max(
        0,
        (data?.tuitions ?? []).findIndex((t) => t.slug === slug),
      ) % STRIPS.length
    ]!;
  async function open(slug: string, path: string) {
    try {
      await switchTuition(slug);
      router.push(`/${slug}/student${path}`);
    } catch (err) {
      toast.error(describeError(err));
    }
  }
  const owed = (data?.fees ?? []).reduce((n, f) => n + f.remaining, 0);

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-muted-foreground">
          {new Date().toLocaleDateString('en-IN', {
            timeZone,
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })}
        </p>
        <h1 className="text-2xl font-semibold">All my tuitions</h1>
      </header>

      {data && (
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {data.tuitions.map((t) => (
            <span key={t.slug} className="flex items-center gap-1.5">
              <span
                className={cn(
                  'h-3 w-1 rounded-full bg-current',
                  strip(t.slug).replace('border-l-', 'text-'),
                )}
              />
              {t.name}
            </span>
          ))}
        </div>
      )}

      <section aria-labelledby="today-h" className="space-y-2">
        <h2 id="today-h" className="font-semibold">
          Today
        </h2>
        {data === null ? (
          <Skeleton className="h-28 w-full rounded-xl" />
        ) : data.today.length === 0 ? (
          <Card className="p-5 text-sm text-muted-foreground">
            No classes today in any tuition.
          </Card>
        ) : (
          <ul className="space-y-2">
            {data.today.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => open(c.slug, '')}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl border border-l-4 bg-card px-3 py-3 text-left hover:bg-accent',
                    strip(c.slug),
                  )}
                >
                  <span className="w-16 text-sm font-medium">{clock(c.startsAt, c.timezone)}</span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block truncate text-sm font-medium',
                        c.status === 'cancelled' && 'line-through text-muted-foreground',
                      )}
                    >
                      {c.batchName}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {c.tuition}
                      {c.timezone !== timeZone ? ` · ${c.timezone}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {c.status === 'cancelled'
                      ? 'Cancelled'
                      : c.checkinOpen && c.myStatus === null
                        ? 'Check in now'
                        : c.myStatus === 'present'
                          ? 'Present ✓'
                          : c.myStatus === 'absent'
                            ? 'Absent'
                            : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="fees-h" className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 id="fees-h" className="font-semibold">
            Fees due
          </h2>
          {data && owed > 0 && (
            <span className="text-sm text-muted-foreground">{formatMoney(owed)} in all</span>
          )}
        </div>
        {data === null ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : data.fees.length === 0 ? (
          <Card className="p-5 text-sm text-muted-foreground">Nothing to pay in any tuition ✓</Card>
        ) : (
          <ul className="space-y-2">
            {data.fees.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => open(f.slug, '/fees')}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl border border-l-4 bg-card px-3 py-3 text-left hover:bg-accent',
                    strip(f.slug),
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {invoiceTitle(f.kind, f.period).replace('Fee for ', '')} · {f.batchName}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {f.tuition} · due {formatDate(f.dueDate)}
                    </span>
                  </span>
                  <span className="text-right text-sm">
                    {formatMoney(f.remaining)}
                    {f.overdue && (
                      <span className="block text-[11px] font-medium text-destructive">
                        Overdue
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
