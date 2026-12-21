'use client';

import { dateKey } from '@/lib/dates';
import { ArrowLeft, CheckSquare } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PickMenu } from '@/components/PickMenu';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { allPages, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney, scheduleText, type ScheduleRule } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Student {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  nameOnly?: boolean;
  createdAt: string;
}

interface JoinRequest {
  id: string;
  createdAt: string;
  fullName: string;
  email: string;
  phone: string | null;
}

interface Batch {
  id: string;
  name: string;
  monthlyFee: number;
  admissionFee: number | null;
  schedule: ScheduleRule[];
}

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

function signedUp(iso: string, timeZone: string): string {
  const days = (Date.parse(dateKey(timeZone)) - Date.parse(dateKey(timeZone, iso))) / 86400000;
  if (days <= 0) return 'Signed up today';
  if (days === 1) return 'Signed up yesterday';
  if (days < 14) return `Signed up ${days} days ago`;
  return `Signed up ${new Date(iso).toLocaleDateString('en-IN', { timeZone, day: 'numeric', month: 'short' })}`;
}

// New signups waiting for a batch. Tap a batch to add them; select several to add them together.
export function UnassignedScreen() {
  const { slug } = useParams<{ slug: string }>();
  const { request, institute, user, timeZone } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';
  const [students, setStudents] = useState<Student[] | null>(null);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkBatch, setBulkBatch] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ students: Student[]; batch: Batch } | null>(null);
  const [busy, setBusy] = useState(false);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, b, r] = await Promise.all([
        allPages(async (page) => {
          const { students, total } = await request<{ students: Student[]; total: number }>(
            `/students?unassigned=true&pageSize=100&page=${page}`,
          );
          return { items: students, total };
        }),
        request<{ batches: Batch[] }>('/batches?status=active'),
        isAdmin
          ? request<{ requests: JoinRequest[] }>('/join-requests')
          : Promise.resolve({ requests: [] as JoinRequest[] }),
      ]);
      setRequests(r.requests);
      setStudents(s.sort((a, b2) => b2.createdAt.localeCompare(a.createdAt)));
      setBatches(b.batches);
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request, isAdmin]);
  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
    setBulkBatch(null);
  };

  async function decide(r: JoinRequest, kind: 'approve' | 'reject') {
    try {
      await request(`/join-requests/${r.id}/${kind}`, { body: {} });
      toast.success(
        kind === 'approve'
          ? `${r.fullName} approved. Add them to a batch below`
          : 'Request declined',
      );
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  async function add() {
    if (!confirm) return;
    setBusy(true);
    const made: string[] = [];
    try {
      for (const s of confirm.students) {
        const r = await request<{ enrollment: { id: string } }>(
          `/batches/${confirm.batch.id}/enrollments`,
          {
            body: { studentId: s.id },
          },
        );
        made.push(r.enrollment.id);
      }
      const names =
        confirm.students.length === 1
          ? confirm.students[0]!.fullName
          : `${confirm.students.length} students`;
      toast.success(`${names} added to ${confirm.batch.name}`, {
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              for (const id of made) await request(`/enrollments/${id}/undo`, { body: {} });
              toast.success('Undone');
            } catch (err) {
              toast.error(describeError(err));
            }
            await load();
          },
        },
        duration: 8000,
      });
      setConfirm(null);
      stopSelecting();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
      await load();
    }
  }

  const list = students ?? [];
  const chosen = list.filter((s) => picked.has(s.id));

  return (
    <div className={cn('space-y-4', selecting && 'pb-44')}>
      <header className="flex items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Back to batches" asChild>
          <Link href={`/${slug}/teacher/batches`}>
            <ArrowLeft className="h-5 w-5" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold leading-tight">
            {selecting ? `${picked.size} selected` : 'New students'}
          </h1>
          {!selecting && students && (
            <p className="text-xs text-muted-foreground">
              {requests.length === 0 && list.length === 0
                ? 'Nobody is waiting'
                : [
                    requests.length > 0 ? `${requests.length} to approve` : null,
                    list.length > 0 ? `${list.length} waiting for a batch` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
            </p>
          )}
        </div>
        {canWrite &&
          list.length > 1 &&
          (selecting ? (
            <Button variant="ghost" size="sm" onClick={stopSelecting}>
              Cancel
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setSelecting(true)}>
              <CheckSquare className="mr-1 h-4 w-4" aria-hidden /> Select
            </Button>
          ))}
      </header>

      {!selecting && requests.length > 0 && (
        <section aria-labelledby="req-h" className="space-y-2">
          <h2 id="req-h" className="font-semibold">
            Waiting for your approval · {requests.length}
          </h2>
          <ul className="space-y-2">
            {requests.map((r) => (
              <li key={r.id}>
                <Card className="space-y-3 p-4">
                  <div>
                    <div className="font-medium">{r.fullName}</div>
                    <div className="text-xs text-muted-foreground">
                      {r.phone ? `${r.phone} · ` : ''}
                      {r.email} · asked {signedUp(r.createdAt, timeZone).replace('Signed up ', '')}
                    </div>
                  </div>
                  {canWrite && (
                    <div className="flex gap-2">
                      <Button className="flex-1" onClick={() => void decide(r, 'approve')}>
                        Approve
                      </Button>
                      <Button
                        variant="outline"
                        className="flex-1"
                        onClick={() => void decide(r, 'reject')}
                      >
                        Decline
                      </Button>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}

      {students === null ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : list.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          Everyone is in a batch 🎉
        </Card>
      ) : (
        <ul className="space-y-3">
          {list.map((s) => (
            <li key={s.id}>
              <Card
                className={cn('p-4', selecting && picked.has(s.id) && 'border-primary')}
                onPointerDown={() => {
                  if (!canWrite || selecting) return;
                  press.current = setTimeout(() => {
                    setSelecting(true);
                    setPicked(new Set([s.id]));
                  }, 500);
                }}
                onPointerUp={() => press.current && clearTimeout(press.current)}
                onPointerLeave={() => press.current && clearTimeout(press.current)}
              >
                <div className="flex items-center gap-3">
                  {selecting && (
                    <input
                      type="checkbox"
                      className="h-5 w-5"
                      checked={picked.has(s.id)}
                      onChange={() => toggle(s.id)}
                      aria-label={`Select ${s.fullName}`}
                    />
                  )}
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
                    {initials(s.fullName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    {s.nameOnly ? (
                      <span className="block truncate font-medium text-foreground">
                        {s.fullName}
                      </span>
                    ) : (
                      <Link
                        href={`/${slug}/teacher/students/${s.id}`}
                        className="block truncate font-medium text-foreground"
                      >
                        {s.fullName}
                      </Link>
                    )}
                    <div className="text-xs text-muted-foreground">
                      {signedUp(s.createdAt, timeZone)}
                      {s.phone ? ` · ${s.phone}` : ''}
                    </div>
                  </div>
                </div>
                {!selecting && canWrite && (
                  <div className="mt-3">
                    {batches.length === 0 ? (
                      <span className="text-xs text-muted-foreground">Create a batch first.</span>
                    ) : (
                      <PickMenu
                        label={`Add ${s.fullName} to a batch`}
                        placeholder="Add to a batch…"
                        options={batches.map((b) => ({ value: b.id, label: b.name }))}
                        onPick={(id) => {
                          const batch = batches.find((x) => x.id === id);
                          if (batch) setConfirm({ students: [s], batch });
                        }}
                      />
                    )}
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      {selecting && (
        <div className="fixed inset-x-0 bottom-14 z-30 space-y-2 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:bottom-0 md:left-60">
          <div className="text-xs text-muted-foreground">
            Add {picked.size} student{picked.size === 1 ? '' : 's'} to
          </div>
          <PickMenu
            label="Batch to add them to"
            placeholder="Choose a batch…"
            value={bulkBatch}
            options={batches.map((b) => ({ value: b.id, label: b.name }))}
            onPick={setBulkBatch}
          />
          <Button
            className="w-full"
            disabled={picked.size === 0 || !bulkBatch}
            onClick={() =>
              setConfirm({ students: chosen, batch: batches.find((b) => b.id === bulkBatch)! })
            }
          >
            Add {picked.size || ''} student{picked.size === 1 ? '' : 's'}
          </Button>
        </div>
      )}

      <Sheet open={confirm !== null} onOpenChange={(v) => !v && setConfirm(null)}>
        <SheetContent side="bottom" className="mx-auto max-w-lg rounded-t-2xl">
          {confirm && (
            <>
              <SheetHeader>
                <SheetTitle>
                  Add{' '}
                  {confirm.students.length === 1
                    ? confirm.students[0]!.fullName
                    : `${confirm.students.length} students`}
                  ?
                </SheetTitle>
                <SheetDescription>
                  to {confirm.batch.name} · {scheduleText(confirm.batch.schedule)}
                </SheetDescription>
              </SheetHeader>
              <dl className="mt-4 divide-y rounded-xl border text-sm">
                <div className="flex justify-between px-3 py-2">
                  <dt className="text-muted-foreground">Monthly fee</dt>
                  <dd>{formatMoney(confirm.batch.monthlyFee)}</dd>
                </div>
                <div className="flex justify-between px-3 py-2">
                  <dt className="text-muted-foreground">Admission fee</dt>
                  <dd>
                    {confirm.batch.admissionFee != null
                      ? formatMoney(confirm.batch.admissionFee)
                      : 'None'}
                  </dd>
                </div>
                <div className="px-3 py-2 text-xs text-muted-foreground">
                  This month’s invoice is issued now.
                  {user?.role === institute?.feesHandledBy &&
                    ' A custom fee or discount can be set later from the batch.'}
                </div>
              </dl>
              <div className="mt-4 flex gap-2">
                <Button variant="ghost" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
                <Button className="flex-1" disabled={busy} onClick={add}>
                  {busy
                    ? 'Adding…'
                    : confirm.students.length === 1
                      ? 'Add student'
                      : `Add ${confirm.students.length} students`}
                </Button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
