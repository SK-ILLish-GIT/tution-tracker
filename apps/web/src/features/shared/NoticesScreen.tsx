'use client';

import { MoreVertical, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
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

interface Notice {
  id: string;
  batchId: string | null;
  batchName: string | null;
  title: string;
  body: string;
  author: string;
  authorId: string;
  createdAt: string;
  editedAt: string | null;
  isNew: boolean;
}

const when = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleDateString('en-IN', { timeZone, day: 'numeric', month: 'short' });

const selectClass =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// Notices from the teacher. The teacher posts, edits and deletes; students read.
export default function NoticesScreen() {
  const { request, user, institute, timeZone } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isTeacher = user?.role === 'teacher' || isAdmin;
  const canWrite =
    isTeacher && institute?.approvalStatus === 'approved' && institute.status === 'active';
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [batches, setBatches] = useState<{ id: string; name: string }[]>([]);
  const [filter, setFilter] = useState<string>('all');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<{ edit: Notice | null } | null>(null);

  const load = useCallback(async () => {
    try {
      const [n, b] = await Promise.all([
        request<{ notices: Notice[] }>('/notices?pageSize=50'),
        isTeacher
          ? request<{ batches: { id: string; name: string }[] }>('/batches?status=active')
          : Promise.resolve({ batches: [] }),
      ]);
      setNotices(n.notices);
      setBatches(b.batches);
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request, isTeacher]);

  useEffect(() => {
    if (!user) return;
    void load().then(() => {
      // Students: once the page has shown what's new, remember it so "New" doesn't repeat.
      if (user.role === 'student')
        void request('/notices/seen', { body: {} }).catch(() => undefined);
    });
  }, [load, user, request]);

  async function remove(n: Notice) {
    if (!confirm(`Delete “${n.title}”? Students will no longer see it.`)) return;
    try {
      await request(`/notices/${n.id}`, { method: 'DELETE' });
      toast.success('Notice deleted');
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  const shown = (notices ?? []).filter(
    (n) => filter === 'all' || (filter === 'everyone' ? n.batchId === null : n.batchId === filter),
  );

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Notices</h1>

      {isTeacher && batches.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Show notices for">
          {[
            ['all', 'All'],
            ['everyone', 'Everyone'],
            ...batches.map((b) => [b.id, b.name] as const),
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id!)}
              className={cn(
                'shrink-0 rounded-full px-3 py-1 text-xs font-medium',
                filter === id
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {notices === null ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : shown.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          {isTeacher
            ? filter === 'all'
              ? 'You have not posted any notices. Tap + to write one.'
              : 'No notices for this group.'
            : 'Nothing new from your teacher.'}
        </Card>
      ) : (
        <ul className="space-y-3">
          {shown.map((n) => {
            const long = n.body.length > 160 || n.body.split('\n').length > 4;
            const expanded = open.has(n.id);
            return (
              <li key={n.id}>
                <Card className={cn('p-4', n.isNew && 'border-primary')}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="font-medium leading-snug">{n.title}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[11px] font-medium',
                            n.batchId
                              ? 'bg-accent text-accent-foreground'
                              : 'bg-muted text-muted-foreground',
                          )}
                        >
                          {n.batchName ?? 'Everyone'}
                        </span>
                        {n.isNew && (
                          <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                            New
                          </span>
                        )}
                      </div>
                    </div>
                    {canWrite && (isAdmin || n.authorId === user?.id) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={`Options for ${n.title}`}>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setSheet({ edit: n })}>
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive"
                            onSelect={() => void remove(n)}
                          >
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  <p
                    className={cn(
                      'mt-2 whitespace-pre-wrap text-sm text-muted-foreground',
                      !expanded && 'line-clamp-4',
                    )}
                  >
                    {n.body}
                  </p>
                  {long && (
                    <button
                      type="button"
                      className="mt-1 text-xs font-medium text-primary"
                      onClick={() =>
                        setOpen((s) => {
                          const next = new Set(s);
                          if (!next.delete(n.id)) next.add(n.id);
                          return next;
                        })
                      }
                    >
                      {expanded ? 'Show less' : 'Read more'}
                    </button>
                  )}
                  <div className="mt-2 text-xs text-muted-foreground">
                    {isTeacher ? n.author : `From ${n.author}`} · {when(n.createdAt, timeZone)}
                    {n.editedAt ? ' · edited' : ''}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {canWrite && (
        <Button
          size="icon"
          aria-label="Post a notice"
          onClick={() => setSheet({ edit: null })}
          className="fixed bottom-20 right-4 z-20 h-14 w-14 rounded-full shadow-lg md:bottom-8 md:right-8"
        >
          <Plus className="h-6 w-6" />
        </Button>
      )}

      <NoticeSheet
        state={sheet}
        isAdmin={isAdmin}
        batches={batches}
        onClose={() => setSheet(null)}
        onDone={() => {
          setSheet(null);
          void load();
        }}
      />
    </div>
  );
}

// Write a new notice, or fix one already posted (its audience can't change).
function NoticeSheet({
  state,
  isAdmin,
  batches,
  onClose,
  onDone,
}: {
  state: { edit: Notice | null } | null;
  /** Only the admin can write to everyone; a teacher writes to one of their batches. */
  isAdmin: boolean;
  batches: { id: string; name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { request } = useAuth();
  const edit = state?.edit ?? null;
  const [audience, setAudience] = useState<'everyone' | 'batch'>(isAdmin ? 'everyone' : 'batch');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [batchId, setBatchId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!state) return;
    setTitle(edit?.title ?? '');
    setBody(edit?.body ?? '');
    setAudience(isAdmin ? 'everyone' : 'batch');
    setBatchId('');
  }, [state, edit, isAdmin]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return toast.error('Write a title and a message');
    if (!edit && audience === 'batch' && !batchId) return toast.error('Choose a batch');
    setBusy(true);
    try {
      if (edit) {
        await request(`/notices/${edit.id}`, { method: 'PATCH', body: { title, body } });
        toast.success('Notice updated');
      } else {
        await request('/notices', {
          body: { title, body, batchId: audience === 'batch' ? batchId : undefined },
        });
        toast.success('Posted. The students were notified');
      }
      onDone();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={state !== null} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90vh] max-w-lg overflow-y-auto rounded-t-2xl"
      >
        <SheetHeader>
          <SheetTitle>{edit ? 'Edit notice' : 'New notice'}</SheetTitle>
          <SheetDescription>
            {edit
              ? `Sent to ${edit.batchName ?? 'everyone'}. Students are not notified again.`
              : 'Students get a notification when you post.'}
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="mt-4 space-y-4">
          {!edit && (
            <div className="space-y-1.5">
              <Label>Send to</Label>
              <div
                role="group"
                aria-label="Send to"
                className="flex overflow-hidden rounded-lg border border-input text-sm"
              >
                {(isAdmin ? (['everyone', 'batch'] as const) : (['batch'] as const)).map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={audience === a}
                    onClick={() => setAudience(a)}
                    className={cn(
                      'flex-1 py-1.5 font-medium',
                      audience === a ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {a === 'everyone' ? 'Everyone' : 'One batch'}
                  </button>
                ))}
              </div>
              <select
                aria-label="Batch"
                className={selectClass}
                value={audience === 'batch' ? batchId : ''}
                disabled={audience !== 'batch'}
                onChange={(e) => setBatchId(e.target.value)}
              >
                <option value="" disabled={audience === 'batch'}>
                  {audience === 'batch' ? 'Choose a batch' : 'Everyone in your workspace'}
                </option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="ntitle">Title</Label>
            <Input
              id="ntitle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nbody">Message</Label>
            <textarea
              id="nbody"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              maxLength={2000}
              required
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="text-right text-xs text-muted-foreground">{body.length} / 2000</div>
          </div>
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Saving…' : edit ? 'Save changes' : 'Post notice'}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
