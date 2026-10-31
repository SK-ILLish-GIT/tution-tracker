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
  const { signIn } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const v = formToObject(e.currentTarget);
    try {
      const session = await signIn({
        slug: (v.slug ?? '').toLowerCase(),
        email: v.email ?? '',
        password: v.password ?? '',
      });
      router.push(`/${session.institute.slug}/${session.user.role}`);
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
          label="Workspace"
          name="slug"
          required
          autoComplete="organization"
          defaultValue={params.get('workspace') ?? ''}
          hint="Your teacher's workspace name, e.g. sharma-maths"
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
