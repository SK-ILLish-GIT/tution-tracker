'use client';

import { Copy, MessageCircle, Plus, Trash2, UserRound } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FormError } from '@/components/Field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Teacher {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: 'admin' | 'teacher';
  alsoTeaches: boolean;
  status: 'active' | 'inactive';
  batches: number;
  students: number;
}

interface Invite {
  id: string;
  note: string | null;
  createdAt: string;
  expiresAt: string;
}

const daysLeft = (iso: string) =>
  Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));

// The admin's list of people who teach, and the one-use link that brings a new teacher in.
export function TeachersScreen() {
  const { request, user, institute } = useAuth();
  const [teachers, setTeachers] = useState<Teacher[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      const res = await request<{ teachers: Teacher[]; invites: Invite[] }>('/teachers');
      setTeachers(res.teachers);
      setInvites(res.invites);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    if (user?.role === 'admin') void load();
  }, [load, user?.role]);

  if (user && user.role !== 'admin') {
    return <p className="text-sm text-muted-foreground">Teachers are managed by the admin.</p>;
  }

  async function createInvite() {
    setBusy(true);
    try {
      const res = await request<{ token: string }>('/teachers/invites', { body: {} });
      setLink(`${window.location.origin}/invite/${res.token}`);
      await load();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy. Select the link and copy it.');
    }
  }

  async function revoke(id: string) {
    try {
      await request(`/teachers/invites/${id}`, { method: 'DELETE' });
      setLink(null);
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  async function remove(t: Teacher) {
    if (!confirm(`Remove ${t.fullName}? They can't sign in again. What they marked stays.`)) return;
    try {
      await request(`/teachers/${t.id}/remove`, { method: 'POST', body: {} });
      toast.success('Teacher removed');
      await load();
    } catch (err) {
      // "Still has batches" is the common case: say it as it is.
      toast.error(err instanceof ApiError ? err.message : describeError(err));
    }
  }

  async function setAlsoTeaches(value: boolean) {
    try {
      await request('/me/staff', { method: 'PATCH', body: { alsoTeaches: value } });
      toast.success(value ? 'You can switch to the Teacher view' : 'Teacher view turned off');
      // The menu shows the switch from the session, so reload it.
      window.location.reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : describeError(err));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Teachers</h1>
        <Button onClick={createInvite} disabled={busy || !canWrite}>
          <Plus className="h-4 w-4" aria-hidden /> Invite teacher
        </Button>
      </div>
      <FormError message={error} />

      {link && (
        <Card className="space-y-3 border-primary/40 p-4">
          <div className="font-medium">Send this link to the teacher</div>
          <p className="text-sm text-muted-foreground">
            It works once and for 7 days. They make their account from it. You won’t see it again.
          </p>
          <code className="block break-all rounded-md bg-muted px-3 py-2 text-xs">{link}</code>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => copy(link)}>
              <Copy className="h-4 w-4" aria-hidden /> Copy
            </Button>
            <Button asChild variant="secondary" className="flex-1">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Join ${institute?.name ?? 'our tuition'} as a teacher: ${link}`)}`}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
              </a>
            </Button>
          </div>
        </Card>
      )}

      {!teachers && !error && <Skeleton className="h-48 w-full rounded-xl" />}
      <ul className="space-y-2">
        {teachers
          ?.filter((t) => t.status === 'active')
          .map((t) => {
            const me = t.id === user?.id;
            return (
              <li key={t.id}>
                <Card className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <UserRound className="h-5 w-5" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{t.fullName}</span>
                        {t.role === 'admin' && (
                          <Badge variant="secondary">Admin{me ? ' · you' : ''}</Badge>
                        )}
                      </div>
                      <div className="truncate text-sm text-muted-foreground">
                        {t.email}
                        {t.phone ? ` · ${t.phone}` : ''}
                      </div>
                      {(t.role === 'teacher' || t.alsoTeaches) && (
                        <div className="mt-1 text-sm">
                          {t.batches} {t.batches === 1 ? 'batch' : 'batches'} · {t.students}{' '}
                          {t.students === 1 ? 'student' : 'students'}
                        </div>
                      )}
                      {t.role === 'admin' && !t.alsoTeaches && (
                        <div className="mt-1 text-sm text-muted-foreground">Does not teach</div>
                      )}
                    </div>
                    {t.role === 'teacher' && canWrite && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${t.fullName}`}
                        onClick={() => remove(t)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  {me && (
                    <label className="mt-3 flex items-center gap-2 border-t pt-3 text-sm">
                      <input
                        type="checkbox"
                        checked={t.alsoTeaches}
                        onChange={(e) => void setAlsoTeaches(e.target.checked)}
                        disabled={!canWrite}
                      />
                      I also teach (adds a Teacher view)
                    </label>
                  )}
                </Card>
              </li>
            );
          })}
      </ul>

      {invites.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground">Links waiting to be used</h2>
          {invites.map((i) => (
            <Card key={i.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <div>
                <div>Invite link</div>
                <div className="text-xs text-muted-foreground">
                  {daysLeft(i.expiresAt)} {daysLeft(i.expiresAt) === 1 ? 'day' : 'days'} left
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => revoke(i.id)}>
                Cancel link
              </Button>
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}
