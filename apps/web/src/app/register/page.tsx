'use client';

import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthField } from '@/components/auth/AuthField';
import { AuthError, AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { api, describeError } from '@/lib/api';

export default function RegisterPage() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  // Students will open this link, so show it as it is typed.
  const [slug, setSlug] = useState('');
  const [host, setHost] = useState('');
  useEffect(() => setHost(window.location.host), []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? '').trim();
    try {
      const res = await api<{ message: string }>('/institutes', {
        body: {
          fullName: text('fullName'),
          name: text('name'),
          slug: text('slug').toLowerCase(),
          subject: text('subject') || undefined,
          contactPhone: text('contactPhone') || undefined,
          email: text('email'),
          password: String(f.get('password') ?? ''),
          alsoTeaches: f.get('alsoTeaches') === 'on',
          acceptTerms: f.get('acceptTerms') === 'on',
        },
      });
      setDone(res.message);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthShell>
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary/15 text-primary">
            <CircleCheck className="h-6 w-6" aria-hidden />
          </div>
          <h1 className="mt-3 text-lg font-semibold">Thanks for registering</h1>
          <p role="status" className="mt-1 text-sm text-muted-foreground">
            {done}
          </p>
          <Button asChild className="mt-4 w-full">
            <Link href="/login">Go to sign in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your workspace"
      subtitle="For tuitions and tuition teachers. Our team approves each new workspace."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-primary">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <AuthField label="Your name" name="fullName" required autoComplete="name" />
        <AuthField
          label="Tuition name"
          name="name"
          required
          hint="For example, Sharma Maths Classes."
        />
        <AuthField
          label="Tuition link"
          name="slug"
          required
          autoComplete="off"
          placeholder="sharma-maths"
          onChange={(e) => setSlug(e.target.value)}
          hint={
            <>
              3–40 lowercase letters, numbers or hyphens. Students will join at{' '}
              <span className="break-all font-medium text-foreground">
                {host || 'your-site'}/{slug.trim().toLowerCase() || 'your-link'}
              </span>
            </>
          }
        />
        <div className="grid grid-cols-2 gap-3">
          <AuthField label="Subject" name="subject" />
          <AuthField label="Phone" name="contactPhone" type="tel" autoComplete="tel" />
        </div>
        <AuthField label="Email" name="email" type="email" required autoComplete="email" />
        <AuthField
          label="Password"
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          hint="At least 10 characters."
        />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="alsoTeaches" defaultChecked className="mt-1" />
          <span>I teach classes myself. You can add other teachers later.</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="acceptTerms" required className="mt-1" />
          <span>I accept the terms of service and privacy policy.</span>
        </label>
        <AuthError message={error} />
        <Button className="w-full" disabled={busy}>
          {busy ? 'Registering…' : 'Create workspace'}
        </Button>
      </form>
    </AuthShell>
  );
}
