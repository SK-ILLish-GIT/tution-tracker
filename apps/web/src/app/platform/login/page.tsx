'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { api, describeError } from '@/lib/api';

export default function PlatformLogin() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ accessToken: string }>('/platform/auth/login', {
        body: formToObject(e.currentTarget),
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
    <main className={styles.page}>
      <h1>Platform sign in</h1>
      <form className={styles.form} onSubmit={onSubmit}>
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
    </main>
  );
}
