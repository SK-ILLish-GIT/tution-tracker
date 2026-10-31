'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { api, describeError } from '@/lib/api';

function ForgotForm() {
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const v = formToObject(e.currentTarget);
    try {
      const res = await api<{ message: string }>('/auth/forgot-password', {
        body: { slug: (v.slug ?? '').toLowerCase(), email: v.email },
      });
      setSent(res.message);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <main className={styles.page}>
        <h1>Check your email</h1>
        <p role="status">{sent}</p>
        <p className={styles.muted}>
          The link works once and expires after an hour. If nothing arrives, check your spam folder.
        </p>
        <p>
          <Link href="/login">Back to sign in</Link>
        </p>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <h1>Reset your password</h1>
      <p className={styles.muted}>We will email you a link to choose a new one.</p>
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
        <FormError message={error} />
        <button className={styles.button} disabled={busy}>
          {busy ? 'Sending…' : 'Send reset link'}
        </button>
      </form>
      <p className={styles.muted}>
        <Link href="/login">Back to sign in</Link>
      </p>
    </main>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense>
      <ForgotForm />
    </Suspense>
  );
}
