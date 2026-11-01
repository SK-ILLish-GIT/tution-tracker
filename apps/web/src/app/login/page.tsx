'use client';

import { Building2, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AuthField } from '@/components/auth/AuthField';
import { AuthError, AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { basePath } from '@/lib/paths';
import { cn } from '@/lib/utils';

type Door = 'student' | 'institute';

const DOORS: { id: Door; label: string; icon: typeof Building2; hint: string }[] = [
  { id: 'institute', label: 'Institute', icon: Building2, hint: 'For admins and teachers of a tuition.' },
  {
    id: 'student',
    label: 'Student',
    icon: UserRound,
    hint: 'For students. Your teacher gives you a link or a code to join.',
  },
];

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { signIn, switchTuition } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Students and institute staff (admin, teacher) use different doors. The last one is remembered.
  const [door, setDoor] = useState<Door>('institute');
  useEffect(() => {
    // A link can choose the door (?as=student), which beats the one used last time.
    const asked = params.get('as');
    if (asked === 'student' || asked === 'institute') return setDoor(asked);
    try {
      const saved = localStorage.getItem('login-door');
      if (saved === 'student' || saved === 'institute') setDoor(saved);
    } catch {
      // Storage can be blocked; the default is fine.
    }
  }, [params]);
  const pick = (d: Door) => {
    setDoor(d);
    setError(null);
    try {
      localStorage.setItem('login-door', d);
    } catch {
      // Nothing depends on it.
    }
  };

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    try {
      // A link that came with a workspace name (?workspace=) still opens that tuition.
      const slug = (params.get('workspace') ?? '').trim().toLowerCase();
      const session = await signIn({
        ...(slug ? { slug } : {}),
        as: door,
        email: String(f.get('email') ?? ''),
        password: String(f.get('password') ?? ''),
      });
      // A profile with no tuition goes to its own page.
      if (!session.institute) return router.push('/me');
      // In several tuitions and no name typed: open the one used last, if this password opens it.
      let landed = session;
      if (!slug && session.tuitions && session.tuitions.length > 1) {
        let last: string | null = null;
        try {
          last = localStorage.getItem('last-tuition');
        } catch {
          last = null;
        }
        if (
          last &&
          last !== session.institute.slug &&
          session.tuitions.some((t) => t.slug === last)
        ) {
          landed = await switchTuition(last);
        }
      }
      if (!landed.institute || landed.user.role === 'person') return router.push('/me');
      router.push(basePath(landed.institute.slug, landed.user.role));
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  const current = DOORS.find((d) => d.id === door)!;

  return (
    <AuthShell
      footer={
        door === 'institute' ? (
          <>
            Running a tuition?{' '}
            <Link href="/register" className="font-medium text-primary">
              Create a workspace
            </Link>
          </>
        ) : (
          <>Joining a tuition? Ask your teacher for their link.</>
        )
      }
    >
      <div role="group" aria-label="Sign in as" className="flex rounded-xl bg-muted p-1">
        {DOORS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={door === id}
            onClick={() => pick(id)}
            className={cn(
              'flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition-colors',
              door === id
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden /> {label}
          </button>
        ))}
      </div>
      {/* Same height for both doors, so the form below never moves when the choice changes. */}
      <p className="mb-3 min-h-10 pt-2 text-xs text-muted-foreground">{current.hint}</p>

      <form onSubmit={onSubmit} className="space-y-4">
        <AuthField label="Email" name="email" type="email" required autoComplete="username" placeholder="you@example.com" />
        <AuthField
          label="Password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          aside={
            <Link href="/forgot-password" className="text-primary">
              Forgot?
            </Link>
          }
        />
        <AuthError message={error} />
        <Button className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
