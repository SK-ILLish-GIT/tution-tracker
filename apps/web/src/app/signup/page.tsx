'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AuthField } from '@/components/auth/AuthField';
import { AuthError, AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

// A student makes their profile once, before or after they have a tuition to join. Joining comes next.
export default function SignupPage() {
  const router = useRouter();
  const { signUpProfile } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim() || undefined;
    try {
      await signUpProfile({
        fullName: v('fullName'),
        phone: v('phone'),
        email: v('email'),
        password: String(f.get('password') ?? ''),
        guardianName: v('guardianName'),
        guardianPhone: v('guardianPhone'),
      });
      router.push('/me');
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <AuthShell
      tagline="For students"
      title="Create your profile"
      subtitle="You make this once. Then you can join any tuition with a link or a code from your teacher."
      footer={
        <>
          Already have a profile?{' '}
          <Link href="/login?as=student" className="font-medium text-primary">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <AuthField label="Your name" name="fullName" required autoComplete="name" />
        <AuthField label="Phone" name="phone" type="tel" required autoComplete="tel" />
        <AuthField
          label="Email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
        />
        <AuthField
          label="Password"
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          hint="At least 10 characters."
        />
        <details className="rounded-md border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">Parent or guardian (optional)</summary>
          <div className="mt-3 space-y-4">
            <AuthField label="Name" name="guardianName" autoComplete="off" />
            <AuthField label="Phone" name="guardianPhone" type="tel" autoComplete="off" />
          </div>
        </details>
        <AuthError message={error} />
        <Button className="w-full" disabled={busy}>
          {busy ? 'Creating…' : 'Create profile'}
        </Button>
      </form>
    </AuthShell>
  );
}
