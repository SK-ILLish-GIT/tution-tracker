'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { count, Pill, slabText, statusOf, type TuitionRow } from '@/components/platform/shared';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';
import { cn } from '@/lib/utils';

const FILTERS = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'pending', label: 'Pending', test: (r: TuitionRow) => r.approvalStatus === 'pending' },
  {
    key: 'active',
    label: 'Active',
    test: (r: TuitionRow) => r.approvalStatus === 'approved' && r.status === 'active',
  },
  { key: 'readonly', label: 'Read-only', test: (r: TuitionRow) => r.status === 'suspended' },
  { key: 'overdue', label: 'Overdue', test: (r: TuitionRow) => !!r.overdueDays },
] as const;

// Every tuition on the platform. Open one to see and change its details.
export default function TuitionsPage() {
  const request = usePlatformRequest();
  const router = useRouter();
  const [rows, setRows] = useState<TuitionRow[] | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all');

  useEffect(() => {
    request<{ institutes: TuitionRow[] }>('/platform/institutes')
      .then((r) => setRows(r.institutes))
      .catch((err) => toast.error(describeError(err)));
  }, [request]);

  const shown = useMemo(() => {
    const test = FILTERS.find((f) => f.key === filter)!.test;
    const q = query.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) =>
        test(r) &&
        (!q ||
          [r.name, r.slug, r.ownerName ?? '', r.ownerEmail ?? ''].some((v) =>
            v.toLowerCase().includes(q),
          )),
    );
  }, [rows, query, filter]);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Tuitions</h1>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Search by name, link or owner"
          aria-label="Search tuitions"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className={cn(
              'whitespace-nowrap rounded-full border px-3 py-1 text-sm',
              filter === f.key
                ? 'border-transparent bg-accent text-accent-foreground'
                : 'text-muted-foreground',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {rows === null ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tuitions match.</p>
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Tuition</th>
                  <th className="px-3 py-2 font-medium">Students</th>
                  <th className="px-3 py-2 font-medium">Teachers</th>
                  <th className="px-3 py-2 font-medium">Price a month</th>
                  <th className="px-3 py-2 font-medium">Owes</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {shown.map((r) => {
                  const s = statusOf(r);
                  return (
                    <tr
                      key={r.id}
                      className="cursor-pointer hover:bg-accent"
                      onClick={() => router.push(`/platform/tuitions/${r.id}`)}
                    >
                      <td className="px-4 py-3">
                        <Link
                          href={`/platform/tuitions/${r.id}`}
                          className="font-medium hover:underline"
                        >
                          {r.name}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          /{r.slug} · {r.ownerName ?? 'No owner'}
                        </div>
                      </td>
                      <td className="px-3 py-3">{r.activeStudents}</td>
                      <td className="px-3 py-3">{r.teachers}</td>
                      <td className="px-3 py-3">
                        {r.monthlyPrice === null ? '—' : formatMoney(r.monthlyPrice)}
                      </td>
                      <td className={cn('px-3 py-3', r.owes > 0 && 'text-destructive')}>
                        {r.owes > 0 ? formatMoney(r.owes) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Pill tone={s.tone}>{s.label}</Pill>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <div className="space-y-2 md:hidden">
            {shown.map((r) => {
              const s = statusOf(r);
              return (
                <Link key={r.id} href={`/platform/tuitions/${r.id}`} className="block">
                  <Card className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{r.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          /{r.slug} · {r.ownerName ?? 'No owner'}
                        </div>
                      </div>
                      <Pill tone={s.tone}>{s.label}</Pill>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                      <span>{count(r.activeStudents, 'student')}</span>
                      <span>{count(r.teachers, 'teacher')}</span>
                      <span>
                        {r.monthlyPrice === null
                          ? slabText(r.slab)
                          : `${formatMoney(r.monthlyPrice)} a month`}
                      </span>
                      {r.owes > 0 && (
                        <span className="text-destructive">Owes {formatMoney(r.owes)}</span>
                      )}
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
