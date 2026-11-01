'use client';

import { ChevronRight, ClipboardList, Receipt, UserPlus, Users } from 'lucide-react';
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
  const row = (href: string, icon: React.ReactNode, title: string, hint: string, strong?: boolean) => (
    <Link href={href} className="block">
      <Card className="flex items-center gap-3 p-4 transition-colors hover:bg-accent/40">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className={strong ? 'font-semibold' : 'font-medium'}>{title}</div>
          <div className="text-sm text-muted-foreground">{hint}</div>
        </div>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </Card>
    </Link>
  );

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold">Hello, {name.split(' ')[0]}</h1>
        <p className="text-sm text-muted-foreground">{institute?.name}</p>
      </header>
      <FormError message={error} />
      {!data && !error && <Skeleton className="h-64 w-full rounded-xl" />}
      {data && (
        <div className="space-y-3">
          {row(
            `${base}/batches/unassigned`,
            <UserPlus className="h-5 w-5" aria-hidden />,
            data.waiting > 0
              ? `${data.waiting} waiting for your approval`
              : 'No one is waiting',
            data.waiting > 0 ? 'Approve or decline new students' : 'New students appear here',
            data.waiting > 0,
          )}
          {row(
            `${base}/teachers`,
            <Users className="h-5 w-5" aria-hidden />,
            `${data.teachers} ${data.teachers === 1 ? 'teacher' : 'teachers'} · ${data.batches} ${data.batches === 1 ? 'batch' : 'batches'}`,
            'Invite teachers and see who teaches what',
          )}
          {row(
            `${base}/fees`,
            <Receipt className="h-5 w-5" aria-hidden />,
            `${formatMoney(data.fees.outstanding)} to collect`,
            `${formatMoney(data.fees.collectedThisMonth)} collected this month${
              data.fees.pendingClaims ? ` · ${data.fees.pendingClaims} payments to confirm` : ''
            }`,
          )}
          {row(
            `${base}/notices`,
            <ClipboardList className="h-5 w-5" aria-hidden />,
            'Notices',
            'Write to everyone or to one batch',
          )}
        </div>
      )}
    </div>
  );
}
