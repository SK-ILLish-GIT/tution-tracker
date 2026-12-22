'use client';

import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AuthField } from '@/components/auth/AuthField';
import { AuthError, AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { api, describeError } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const email = String(new FormData(e.currentTarget).get('email') ?? '');
    try {
      const res = await api<{ message: string }>('/auth/forgot-password', { body: { email } });
      setSent(res.message);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link href="/login" className="font-medium text-primary">
      Back to sign in
    </Link>
  );

  if (sent) {
    return (
      <AuthShell footer={back}>
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary/15 text-primary">
            <MailCheck className="h-6 w-6" aria-hidden />
          </div>
          <h1 className="mt-3 text-lg font-semibold">Check your email</h1>
          <p role="status" className="mt-1 text-sm">
            {sent}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            The link works once and expires after an hour. If nothing arrives, check your spam
            folder.
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your email and we’ll send a link to choose a new one."
      footer={back}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <AuthField
          label="Email"
          name="email"
          type="email"
          required
          autoComplete="username"
          placeholder="you@example.com"
        />
        <AuthError message={error} />
        <Button className="w-full" disabled={busy}>
          {busy ? 'Sending…' : 'Send reset link'}
        </Button>
      </form>
    </AuthShell>
  );
}
