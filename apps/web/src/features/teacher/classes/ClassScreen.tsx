'use client';

import { ArrowLeft, MoreVertical, Search } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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

interface Session {
  id: string;
  batchId: string;
  batchName: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'held' | 'cancelled';
  cancelReason: string | null;
  checkinOpen: boolean;
  checkinCode: string | null;
  listApproved: boolean;
  canMark: boolean;
  editable: boolean;
}

interface RosterEntry {
  enrollmentId: string;
  studentId: string;
  fullName: string;
  status: 'present' | 'absent' | null;
  awaitingApproval: boolean;
}

interface View {
  session: Session;
  roster: RosterEntry[];
}

const POLL_MS = 3000;
const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

// The class screen: show the code, tick students present or absent, and finish.
export function ClassScreen() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const { request, institute } = useAuth();
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [sheet, setSheet] = useState<'cancel' | 'finish' | null>(null);
  const [reason, setReason] = useState('');
  const order = useRef<string[] | null>(null);

  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      setView(await request<View>(`/sessions/${id}`));
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request, id]);
  useEffect(() => {
    void load();
  }, [load]);

  const open = view?.session.checkinOpen ?? false;
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [open, load]);

  // Row order is fixed when the screen first loads (needs approval, then not marked, then marked),
  // so a row never jumps away from under the teacher's thumb as they tap.
  if (view && order.current === null) {
    const rank = (r: RosterEntry) => (r.awaitingApproval ? 0 : r.status === null ? 1 : 2);
    order.current = [...view.roster]
      .sort((a, b) => rank(a) - rank(b) || a.fullName.localeCompare(b.fullName))
      .map((r) => r.enrollmentId);
  }

  async function act(path: string, method: 'POST' | 'PUT', body: unknown = {}) {
    setBusy(true);
    try {
      setView(await request<View>(path, { method, body }));
    } catch (err) {
      toast.error(describeError(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!view) return <Skeleton className="h-96 w-full rounded-2xl" />;

  const { session, roster } = view;
  const count = (s: 'present' | 'absent' | null) => roster.filter((r) => r.status === s).length;
  const awaiting = roster.filter((r) => r.awaitingApproval).length;
  const cancelled = session.status === 'cancelled';
  const markable = canWrite && session.canMark && session.editable && !cancelled;
  const finished = session.status === 'held' || session.listApproved;
  const present = count('present');
  const absent = count('absent');
  const rate = present + absent > 0 ? Math.round((present / (present + absent)) * 100) : 0;

  const sorted = (order.current ?? [])
    .map((eid) => roster.find((r) => r.enrollmentId === eid))
    .filter((r): r is RosterEntry => !!r)
    .concat(roster.filter((r) => !order.current!.includes(r.enrollmentId)));
  const needle = q.trim().toLowerCase();
  const rows = needle ? sorted.filter((r) => r.fullName.toLowerCase().includes(needle)) : sorted;

  const mark = (enrollmentId: string, status: 'present' | 'absent') =>
    act(`/sessions/${id}/attendance`, 'PUT', { marks: [{ enrollmentId, status }] });
  const markAllPresent = () =>
    act(`/sessions/${id}/attendance`, 'PUT', {
      marks: roster.map((r) => ({ enrollmentId: r.enrollmentId, status: 'present' })),
    });

  async function cancelClass() {
    setBusy(true);
    try {
      await request(`/sessions/${id}/cancel`, {
        method: 'POST',
        body: { reason: reason || undefined },
      });
      toast.success('Class cancelled');
      setSheet(null);
      await load();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setSheet(null);
    await act(`/sessions/${id}/checkin/approve-all`, 'POST');
    toast.success('Attendance saved');
  }

  const showBar = markable && !session.listApproved;

  return (
    <div className={cn('space-y-4', showBar && 'pb-20')}>
      <header className="flex items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Back" onClick={() => router.back()}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold leading-tight">{session.batchName}</h1>
          <p className="text-xs text-muted-foreground">
            {new Date(session.startsAt).toLocaleDateString('en-IN', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
            })}{' '}
            · {clock(session.startsAt)} – {clock(session.endsAt)}
          </p>
        </div>
        {cancelled ? (
          <Badge variant="outline">Cancelled</Badge>
        ) : finished ? (
          <Badge variant="secondary">Marked</Badge>
        ) : null}
        {canWrite && !cancelled && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More">
                <MoreVertical className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/${slug}/teacher/batches/${session.batchId}`}>Open batch</Link>
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onSelect={() => setSheet('cancel')}>
                Cancel this class
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      {cancelled && (
        <Card className="p-4 text-sm">
          This class was cancelled{session.cancelReason ? `: ${session.cancelReason}` : ''}. It has
          no attendance.
        </Card>
      )}

      {!cancelled && !session.canMark && (
        <p role="status" className="rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground">
          This class hasn’t started. You can take attendance from an hour before it begins.
        </p>
      )}
      {!cancelled && session.canMark && !session.editable && (
        <p role="status" className="rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
          This class is too old to change, so the marks are locked.
        </p>
      )}

      {open && session.checkinCode && (
        <section
          aria-label="Check-in code"
          className="rounded-2xl bg-success p-5 text-center text-primary-foreground"
        >
          <p className="text-xs font-medium opacity-90">Students enter this code</p>
          <p
            className="my-1 text-4xl font-semibold tracking-[0.3em]"
            aria-label={`Check-in code ${session.checkinCode}`}
          >
            {session.checkinCode.slice(0, 3)} {session.checkinCode.slice(3)}
          </p>
          <p className="text-xs opacity-90">
            {awaiting} of {roster.length} checked in
          </p>
        </section>
      )}

      {finished && !cancelled && (
        <div className="grid grid-cols-3 gap-2 text-center">
          <Card className="p-3">
            <div className="text-xl font-semibold text-success">{present}</div>
            <div className="text-xs text-muted-foreground">Present</div>
          </Card>
          <Card className="p-3">
            <div className="text-xl font-semibold text-destructive">{absent}</div>
            <div className="text-xs text-muted-foreground">Absent</div>
          </Card>
          <Card className="p-3">
            <div className="text-xl font-semibold">{rate}%</div>
            <div className="text-xs text-muted-foreground">Rate</div>
          </Card>
        </div>
      )}

      {!cancelled && (
        <section aria-labelledby="roster-heading" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 id="roster-heading" className="font-semibold">
              Students · {roster.length}
            </h2>
            {markable && roster.length > 0 && (
              <Button variant="outline" size="sm" disabled={busy} onClick={markAllPresent}>
                Mark all present
              </Button>
            )}
          </div>
          {!finished && (
            <p className="text-xs text-muted-foreground" role="status">
              {present} present · {absent} absent · {count(null)} not marked
            </p>
          )}
          {roster.length >= 8 && (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search students"
                className="pl-9"
                aria-label="Search students"
              />
            </div>
          )}
          {roster.length === 0 ? (
            <p className="text-sm text-muted-foreground">No students are in this batch.</p>
          ) : (
            <ul aria-label="Attendance list" className="divide-y rounded-2xl border bg-card">
              {rows.map((r) => (
                <li key={r.enrollmentId} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
                    {initials(r.fullName)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.fullName}</span>
                    <span
                      className={cn(
                        'block text-xs',
                        r.awaitingApproval ? 'text-warning' : 'text-muted-foreground',
                      )}
                    >
                      {r.awaitingApproval
                        ? 'Checked in · approve'
                        : r.status === null
                          ? 'Not marked'
                          : ' '}
                    </span>
                  </span>
                  <div
                    role="group"
                    aria-label={`Mark ${r.fullName}`}
                    className="flex overflow-hidden rounded-lg border border-input"
                  >
                    {(['present', 'absent'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        disabled={!markable || busy}
                        aria-pressed={r.status === s}
                        aria-label={`${s === 'present' ? 'Present' : 'Absent'}: ${r.fullName}`}
                        onClick={() => mark(r.enrollmentId, s)}
                        className={cn(
                          'h-10 w-11 text-sm font-semibold transition-colors disabled:opacity-60',
                          r.status === s
                            ? s === 'present'
                              ? 'bg-success text-primary-foreground'
                              : 'bg-destructive text-destructive-foreground'
                            : 'bg-background text-muted-foreground hover:bg-accent',
                        )}
                      >
                        {s === 'present' ? 'P' : 'A'}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
              {rows.length === 0 && (
                <li className="px-3 py-4 text-center text-sm text-muted-foreground">
                  No student matches.
                </li>
              )}
            </ul>
          )}
        </section>
      )}

      {showBar && (
        <div className="fixed inset-x-0 bottom-14 z-30 flex gap-2 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:bottom-0 md:left-60">
          {open ? (
            <>
              <Button
                variant="outline"
                className="flex-1"
                disabled={busy}
                onClick={() => act(`/sessions/${id}/checkin/close`, 'POST')}
              >
                Close check-in
              </Button>
              <Button className="flex-[1.4]" disabled={busy} onClick={() => setSheet('finish')}>
                Approve and finish
              </Button>
            </>
          ) : (
            <>
              <Button
                className="flex-1"
                disabled={busy}
                onClick={() => act(`/sessions/${id}/checkin/open`, 'POST')}
              >
                Start check-in
              </Button>
              {(awaiting > 0 || count(null) < roster.length) && (
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => setSheet('finish')}
                >
                  Finish
                </Button>
              )}
            </>
          )}
        </div>
      )}

      <Sheet open={sheet !== null} onOpenChange={(v) => !v && setSheet(null)}>
        <SheetContent side="bottom" className="mx-auto max-w-lg rounded-t-2xl">
          {sheet === 'finish' && (
            <>
              <SheetHeader>
                <SheetTitle>Finish this class?</SheetTitle>
                <SheetDescription>
                  {roster.length - count(null)} marked students are saved as they are, and the other{' '}
                  {count(null)} are marked absent. You can still change anyone afterwards.
                </SheetDescription>
              </SheetHeader>
              <div className="mt-4 flex gap-2">
                <Button variant="ghost" onClick={() => setSheet(null)}>
                  Not yet
                </Button>
                <Button className="flex-1" onClick={finish}>
                  Approve and finish
                </Button>
              </div>
            </>
          )}
          {sheet === 'cancel' && (
            <>
              <SheetHeader>
                <SheetTitle>Cancel this class?</SheetTitle>
                <SheetDescription>
                  Students are told it’s cancelled. This only works if no attendance has been
                  recorded.
                </SheetDescription>
              </SheetHeader>
              <div className="mt-4 space-y-1.5">
                <Label htmlFor="reason">Reason (optional)</Label>
                <Input
                  id="reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={200}
                  placeholder="Teacher unwell"
                />
              </div>
              <div className="mt-4 flex gap-2">
                <Button variant="ghost" onClick={() => setSheet(null)}>
                  Keep class
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  disabled={busy}
                  onClick={cancelClass}
                >
                  Cancel class
                </Button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
