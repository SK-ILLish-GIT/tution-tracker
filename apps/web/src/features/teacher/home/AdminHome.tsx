'use client';

import {
  ChevronRight,
  ClipboardList,
  Receipt,
  School,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';

interface Overview {
  waiting: number;
  teachers: number;
  batches: number;
  fees: { outstanding: number; overdue: number; collectedThisMonth: number; pendingClaims: number };
}

// What the admin needs first: who is waiting to join, who teaches, and how fees stand.
export function AdminHome({ name }: { name: string }) {
  const { slug } = useParams<{ slug: string }>();
  const { request, institute } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      request<{ requests: unknown[] }>('/join-requests'),
      request<{ teachers: { status: string; role: string; alsoTeaches: boolean }[] }>('/teachers'),
      request<{ batches: { status: string }[] }>('/batches?status=active'),
      request<Overview['fees']>('/reports/fees/summary'),
    ])
      .then(([j, t, b, f]) =>
        setData({
          waiting: j.requests.length,
          // Only people who teach: an admin who does not teach is not counted.
          teachers: t.teachers.filter(
            (x) => x.status === 'active' && (x.role === 'teacher' || x.alsoTeaches),
          ).length,
          batches: b.batches.length,
          fees: f,
        }),
      )
      .catch((err) => setError(describeError(err)));
  }, [request]);

  const base = `/${slug}/teacher`;
  const row = (href: string, Icon: LucideIcon, tint: string, title: string, hint: string) => (
    <Link href={href} className="block rounded-2xl">
      <Card className="flex h-full items-center gap-3 p-4 transition-colors hover:bg-accent lg:p-6">
        <div className={`clay-icon ${tint}`}>
          <Icon aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg lg:text-xl">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
        </div>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </Card>
    </Link>
  );

  return (
    <div className="space-y-6">
      <header className="clay-panel flex items-center justify-between gap-4 bg-lavender p-5 lg:p-8">
        <div>
          <h1 className="text-3xl font-semibold lg:text-4xl">Hello, {name.split(' ')[0]}</h1>
          <p className="mt-1 font-bold">{institute?.name}</p>
        </div>
        <span className="clay-icon rotate-6 bg-peach lg:h-16 lg:w-16">
          <School aria-hidden />
        </span>
      </header>
      <FormError message={error} />
      {!data && !error && <Skeleton className="h-64 w-full rounded-xl" />}
      {data && (
        <div className="grid gap-5 lg:grid-cols-2">
          {row(
            `${base}/batches/unassigned`,
            UserPlus,
            'bg-peach',
            data.waiting > 0 ? `${data.waiting} waiting for your approval` : 'No one is waiting',
            data.waiting > 0 ? 'Approve or decline new students' : 'New students appear here',
          )}
          {row(
            `${base}/teachers`,
            Users,
            'bg-skyblue',
            `${data.teachers} ${data.teachers === 1 ? 'teacher' : 'teachers'} · ${data.batches} ${data.batches === 1 ? 'batch' : 'batches'}`,
            'Invite teachers and see who teaches what',
          )}
          {row(
            `${base}/fees`,
            Receipt,
            'bg-mint',
            `${formatMoney(data.fees.outstanding)} to collect`,
            `${formatMoney(data.fees.collectedThisMonth)} collected this month${
              data.fees.pendingClaims ? ` · ${data.fees.pendingClaims} payments to confirm` : ''
            }`,
          )}
          {row(
            `${base}/notices`,
            ClipboardList,
            'bg-lavender',
            'Notices',
            'Write to everyone or to one batch',
          )}
        </div>
      )}
    </div>
  );
}
