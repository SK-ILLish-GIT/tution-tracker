'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AuthField } from '@/components/auth/AuthField';
import { AuthError, AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { api, describeError } from '@/lib/api';

export default function PlatformLogin() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    try {
      const res = await api<{ accessToken: string }>('/platform/auth/login', {
        body: { email: f.get('email'), password: f.get('password') },
      });
      try {
        sessionStorage.setItem('platformToken', res.accessToken);
      } catch {
        setError('Your browser blocked session storage, so sign-in cannot continue.');
        setBusy(false);
        return;
      }
      router.push('/platform');
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <AuthShell
      tagline="Platform console"
      title="Platform sign in"
      subtitle="For the people who run the product, not for a tuition."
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
        <AuthField
          label="Password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
        />
        <AuthError message={error} />
        <Button className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthShell>
  );
}
