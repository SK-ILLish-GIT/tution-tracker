'use client';

import { ChevronRight, Plus, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney, scheduleText, type ScheduleRule } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BatchSheets } from './BatchSheets';

interface Batch {
  id: string;
  name: string;
  subject: string | null;
  status: string;
  monthlyFee: number;
  activeStudents: number;
  teacher?: { id: string; name: string | null };
  schedule: ScheduleRule[];
}

interface Overview {
  id: string;
  nextClassAt: string | null;
  dueAmount: number;
  lowAttendanceCount: number;
}

// Every batch as a card, and a nudge for new signups. Search lives in the top bar.
export function BatchesScreen() {
  const { slug } = useParams<{ slug: string }>();
  const { request, user, institute } = useAuth();
  const isAdmin = user?.role === 'admin';
  // Nothing can be created until the platform team has approved the tuition (or while it is read-only).
  const blocked =
    institute?.approvalStatus === 'rejected'
      ? 'This tuition was not approved, so you can’t add batches. Please contact us.'
      : institute?.approvalStatus === 'pending'
        ? 'You can add batches once we approve your tuition. Until then, look around.'
        : institute?.status === 'suspended'
          ? 'This tuition is read-only right now, so you can’t add batches.'
          : null;
  const base = `/${slug}/teacher`;
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [asking, setAsking] = useState(0);
  const [overview, setOverview] = useState<Record<string, Overview>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [b, w, o, q] = await Promise.all([
        request<{ batches: Batch[] }>('/batches'),
        request<{ total: number }>('/students?unassigned=true&pageSize=1'),
        request<{ batches: Overview[] }>('/batches/overview'),
        // Only the admin approves new students.
        isAdmin
          ? request<{ requests: unknown[] }>('/join-requests')
          : Promise.resolve({ requests: [] as unknown[] }),
      ]);
      setAsking(q.requests.length);
      setBatches(b.batches);
      setOverview(Object.fromEntries(o.batches.map((x) => [x.id, x])));
      setWaiting(w.total);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request, isAdmin]);
  useEffect(() => {
    void load();
  }, [load]);

  const visible = (batches ?? []).filter((b) =>
    showArchived ? b.status === 'archived' : b.status === 'active',
  );

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Batches</h1>

      <div className="flex gap-2" role="group" aria-label="Show">
        {[
          ['Active', (batches ?? []).filter((b) => b.status === 'active').length, false],
          ['Archived', (batches ?? []).filter((b) => b.status === 'archived').length, true],
        ].map(([label, n, arch]) => (
          <button
            key={String(label)}
            type="button"
            aria-pressed={showArchived === arch}
            onClick={() => setShowArchived(arch as boolean)}
            className={cn(
              'rounded-full px-3 py-1 text-xs font-medium',
              showArchived === arch
                ? 'bg-accent text-accent-foreground'
                : 'bg-muted text-muted-foreground',
            )}
          >
            {label} {batches ? String(n) : ''}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {waiting + asking > 0 && (
        <Link
          href={`${base}/batches/unassigned`}
          className="flex items-center gap-3 rounded-2xl bg-accent px-4 py-3 text-accent-foreground"
        >
          <UserPlus className="h-5 w-5" aria-hidden />
          <span className="flex-1 text-sm font-medium">
            {asking > 0
              ? `${asking} waiting for approval${waiting > 0 ? ` · ${waiting} not in a batch` : ''}`
              : `Not in a batch yet · ${waiting} student${waiting > 1 ? 's' : ''}`}
          </span>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      )}

      {blocked && (
        <Card role="status" className="p-4 text-sm text-muted-foreground">
          {blocked}
        </Card>
      )}

      {batches === null ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : visible.length === 0 ? (
        blocked ? null : (
          <Card className="p-5 text-sm text-muted-foreground">
            No batches yet. Tap + to create your first one.
          </Card>
        )
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {visible.map((b) => (
            <li key={b.id}>
              <Link
                href={`${base}/batches/${b.id}`}
                className="block h-full rounded-2xl border bg-card p-4 text-foreground hover:bg-accent"
              >
                {(() => {
                  const o = overview[b.id];
                  const chip =
                    o && o.dueAmount > 0
                      ? {
                          text: `${formatMoney(o.dueAmount)} due`,
                          cls: 'bg-destructive/15 text-destructive',
                        }
                      : o && o.lowAttendanceCount > 0
                        ? {
                            text: `${o.lowAttendanceCount} student${o.lowAttendanceCount > 1 ? 's' : ''} low`,
                            cls: 'bg-warning/15 text-warning',
                          }
                        : null;
                  return (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium">{b.name}</div>
                        {chip && (
                          <span
                            className={cn(
                              'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                              chip.cls,
                            )}
                          >
                            {chip.text}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {scheduleText(b.schedule)}
                      </div>
                      {isAdmin && b.teacher && (
                        <div className="mt-1 text-xs text-muted-foreground">
                          Teacher: {b.teacher.name}
                        </div>
                      )}
                      <div className="mt-3 text-sm">
                        {b.activeStudents} student{b.activeStudents === 1 ? '' : 's'}
                        <span className="text-muted-foreground">
                          {' · '}
                          {b.status === 'archived'
                            ? 'Archived'
                            : o?.nextClassAt
                              ? `Next ${new Date(o.nextClassAt).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
                              : 'No upcoming class'}
                        </span>
                      </div>
                    </>
                  );
                })()}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Button
        size="icon"
        aria-label="Add a batch or student"
        disabled={!!blocked}
        title={blocked ?? undefined}
        onClick={() => setAdding(true)}
        className="fixed bottom-20 right-4 z-20 h-14 w-14 rounded-full shadow-lg md:bottom-8 md:right-8"
      >
        <Plus className="h-6 w-6" />
      </Button>
      <BatchSheets open={adding} onOpenChange={setAdding} onDone={() => void load()} />
    </div>
  );
}
