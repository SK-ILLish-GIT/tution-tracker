'use client';

import { ChevronRight } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { TuitionPreview, type PublicTuition } from '@/features/public/TuitionPreview';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Hub {
  profile: { fullName: string; email: string };
  tuitions: { slug: string; name: string; status: string }[];
  requests: {
    id: string;
    status: 'pending' | 'rejected';
    slug: string;
    name: string;
    subject: string | null;
  }[];
}

// A student's own page: the tuitions they are in, requests still waiting, and a way to add another
// with a code or the teacher's link.
export function HubScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { request, switchTuition, user } = useAuth();
  const [hub, setHub] = useState<Hub | null>(null);
  const [input, setInput] = useState('');
  const [found, setFound] = useState<{
    info: PublicTuition;
    by: { code: string } | { slug: string };
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setHub(await request<Hub>('/me/hub'));
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    if (user) void load();
  }, [load, user]);
  useEffect(() => {
    if (params.get('add')) field.current?.focus();
  }, [params, hub]);

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    const raw = input.trim().replace(/\/+$/, '');
    const last = raw.split('/').pop() ?? '';
    if (!last) return;
    setBusy(true);
    setFound(null);
    try {
      // An 8-character code with no dash is a code; anything else is a tuition name from a link.
      const asCode = /^[A-Za-z0-9]{8}$/.test(last) && !last.includes('-');
      if (asCode) {
        try {
          const code = last.toUpperCase();
          setFound({ info: await api<PublicTuition>(`/public/join/${code}`), by: { code } });
          return;
        } catch (err) {
          if (!(err instanceof ApiError) || err.status !== 404) throw err;
        }
      }
      const slug = last.toLowerCase();
      setFound({
        info: await api<PublicTuition>(`/public/institutes/${encodeURIComponent(slug)}`),
        by: { slug },
      });
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.status === 404
          ? 'No tuition found. Check the code or the link'
          : describeError(err),
      );
    } finally {
      setBusy(false);
    }
  }

  async function ask(body: { code?: string; slug?: string }, name: string) {
    setBusy(true);
    try {
      const res = await request<{ status: 'pending' | 'member' }>('/me/join', { body });
      toast.success(
        res.status === 'member'
          ? `You are in ${name}`
          : `Request sent to ${name}. They will approve it`,
      );
      setFound(null);
      setInput('');
      await load();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function open(slug: string) {
    try {
      await switchTuition(slug);
      router.push(`/${slug}/student`);
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  async function withdraw(id: string) {
    try {
      await request(`/me/requests/${id}/withdraw`, { body: {} });
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm text-muted-foreground">Welcome</p>
        <h1 className="text-2xl font-semibold">{hub?.profile.fullName ?? user?.fullName ?? ' '}</h1>
      </header>

      {hub === null ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : (
        <>
          {hub.tuitions.length > 0 && (
            <section aria-labelledby="mine" className="space-y-2">
              <h2 id="mine" className="font-semibold">
                Your tuitions
              </h2>
              <ul className="divide-y rounded-2xl border bg-card">
                {hub.tuitions.map((t) => (
                  <li key={t.slug}>
                    <button
                      type="button"
                      onClick={() => void open(t.slug)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-accent"
                    >
                      <span className="font-medium">{t.name}</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {hub.requests.length > 0 && (
            <section aria-labelledby="waiting" className="space-y-2">
              <h2 id="waiting" className="font-semibold">
                Requests
              </h2>
              <ul className="space-y-2">
                {hub.requests.map((r) => (
                  <li key={r.id}>
                    <Card className="p-4">
                      <div className="font-medium">{r.name}</div>
                      <p className="text-sm text-muted-foreground">
                        {r.status === 'pending'
                          ? 'Waiting for your teacher to approve. You will see your batches once you are added.'
                          : 'Your teacher did not accept this request.'}
                      </p>
                      <div className="mt-2">
                        {r.status === 'pending' ? (
                          <Button variant="ghost" size="sm" onClick={() => void withdraw(r.id)}>
                            Take back
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void ask({ slug: r.slug }, r.name)}
                          >
                            Ask again
                          </Button>
                        )}
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {hub.tuitions.length === 0 && hub.requests.length === 0 && (
            <Card className="p-5 text-sm text-muted-foreground">
              Your profile is ready. Add a tuition with its code, or open the link your teacher
              shared.
            </Card>
          )}
        </>
      )}

      <section aria-labelledby="add" className="space-y-3">
        <h2 id="add" className="font-semibold">
          Add a tuition
        </h2>
        <form onSubmit={lookup} className="space-y-2">
          <Label htmlFor="code">Tuition code or link</Label>
          <div className="flex gap-2">
            <Input
              id="code"
              ref={field}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="e.g. 9VXVJUKX"
              autoCapitalize="characters"
              autoComplete="off"
            />
            <Button type="submit" disabled={busy || !input.trim()}>
              Find
            </Button>
          </div>
        </form>
        {found && (
          <Card className="space-y-4 p-4">
            <TuitionPreview info={found.info} />
            <Button
              className="w-full"
              disabled={busy}
              onClick={() => void ask(found.by, found.info.name)}
            >
              Ask to join {found.info.name}
            </Button>
            <p className="text-xs text-muted-foreground">
              Your teacher approves new students. Your name and phone are shared with them.
            </p>
          </Card>
        )}
      </section>
    </div>
  );
}
