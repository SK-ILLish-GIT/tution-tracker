'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { api, ApiError, describeError } from '@/lib/api';

function ResetForm() {
  const token = useSearchParams().get('token');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formToObject(e.currentTarget);
    if (v.password !== v.confirm) return setError('The two passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api('/auth/reset-password', { body: { token, password: v.password } });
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
      <main className={styles.page}>
        <h1>This link has expired</h1>
        <p className={styles.muted}>
          Reset links work once and last an hour. Ask for a new one and use the latest email.
        </p>
        <p>
          <Link href="/forgot-password">Send a new link</Link>
        </p>
      </main>
    );
  }

  if (done) {
    return (
      <main className={styles.page}>
        <h1>Password changed</h1>
        <p role="status">You have been signed out everywhere. Sign in with your new password.</p>
        <p>
          <Link href="/login">Go to sign in</Link>
        </p>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <h1>Choose a new password</h1>
      <form className={styles.form} onSubmit={onSubmit}>
        <Field
          label="New password"
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          hint="At least 10 characters."
        />
        <Field
          label="Type it again"
          name="confirm"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
        />
        <FormError message={error} />
        <button className={styles.button} disabled={busy}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
