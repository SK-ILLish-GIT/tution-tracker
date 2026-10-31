'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { signIn, switchTuition } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const v = formToObject(e.currentTarget);
    try {
      const slug = (v.slug ?? '').trim().toLowerCase();
      const session = await signIn({
        ...(slug ? { slug } : {}),
        email: v.email ?? '',
        password: v.password ?? '',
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
      router.push(`/${landed.institute.slug}/${landed.user.role}`);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <h1>Sign in</h1>
      <form className={styles.form} onSubmit={onSubmit}>
        <Field
          label="Tuition name (optional)"
          name="slug"
          autoComplete="organization"
          defaultValue={params.get('workspace') ?? ''}
          hint="e.g. sharma-maths. Students can leave this empty and sign in with just email and password."
        />
        <Field label="Email" name="email" type="email" required autoComplete="username" />
        <Field
          label="Password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
        />
        <FormError message={error} />
        <button className={styles.button} disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className={styles.muted}>
        <Link
          href={`/forgot-password${params.get('workspace') ? `?workspace=${params.get('workspace')}` : ''}`}
        >
          Forgot your password?
        </Link>
      </p>
      <p className={styles.muted}>
        New teacher? <Link href="/register">Create a workspace</Link>
      </p>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
