'use client';

import { CircleCheck, TimerOff } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AuthField } from '@/components/auth/AuthField';
import { AuthError, AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { api, ApiError, describeError } from '@/lib/api';

function ResetForm() {
  const token = useSearchParams().get('token');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password') ?? '');
    if (password !== String(f.get('confirm') ?? ''))
      return setError('The two passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api('/auth/reset-password', { body: { token, password } });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_TOKEN') setExpired(true);
      else setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  if (!token || expired) {
    return (
      <AuthShell>
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <TimerOff className="h-6 w-6" aria-hidden />
          </div>
          <h1 className="mt-3 text-lg font-semibold">This link has expired</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Reset links work once and last an hour. Ask for a new one and use the latest email.
          </p>
          <Button asChild className="mt-4 w-full">
            <Link href="/forgot-password">Send a new link</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell>
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary/15 text-primary">
            <CircleCheck className="h-6 w-6" aria-hidden />
          </div>
          <h1 className="mt-3 text-lg font-semibold">Password changed</h1>
          <p role="status" className="mt-1 text-sm text-muted-foreground">
            You have been signed out everywhere. Sign in with your new password.
          </p>
          <Button asChild className="mt-4 w-full">
            <Link href="/login">Go to sign in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password">
      <form onSubmit={onSubmit} className="space-y-4">
        <AuthField
          label="New password"
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          hint="At least 10 characters."
        />
        <AuthField
          label="Type it again"
          name="confirm"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
        />
        <AuthError message={error} />
        <Button className="w-full" disabled={busy}>
          {busy ? 'Saving…' : 'Change password'}
        </Button>
      </form>
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
