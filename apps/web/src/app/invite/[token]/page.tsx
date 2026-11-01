'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthField } from '@/components/auth/AuthField';
import { AuthError, AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { api, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { basePath } from '@/lib/paths';

// A teacher opens the admin's link, makes their account, and lands in their new tuition.
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const { signIn } = useAuth();
  const [tuition, setTuition] = useState<{ name: string; slug: string } | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ institute: { name: string; slug: string } }>(`/public/invites/${token}`)
      .then((r) => setTuition(r.institute))
      .catch(() => setInvalid(true));
  }, [token]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!tuition) return;
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '').trim();
    const password = String(f.get('password') ?? '');
    try {
      await api('/auth/accept-invite', {
        body: {
          token,
          fullName: String(f.get('fullName') ?? ''),
          email,
          phone: String(f.get('phone') ?? '') || undefined,
          password,
        },
      });
      const session = await signIn({ slug: tuition.slug, email, password });
      router.push(basePath(tuition.slug, session.user.role === 'admin' ? 'admin' : 'teacher'));
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={
        invalid
          ? 'This link doesn’t work any more'
          : tuition
            ? `Join ${tuition.name} as a teacher`
            : 'Loading…'
      }
      subtitle={
        invalid
          ? 'It may have been used or have expired. Ask the admin for a new one.'
          : 'Make your account. You’ll teach the batches the admin gives you.'
      }
    >
      {tuition && !invalid && (
        <form onSubmit={onSubmit} className="space-y-4">
          <AuthField label="Your name" name="fullName" required autoComplete="name" />
          <AuthField label="Email" name="email" type="email" required autoComplete="email" />
          <AuthField label="Phone" name="phone" type="tel" autoComplete="tel" />
          <AuthField
            label="Password"
            name="password"
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            hint="At least 10 characters."
          />
          <AuthError message={error} />
          <Button className="w-full" disabled={busy}>
            {busy ? 'Joining…' : 'Create account and join'}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
