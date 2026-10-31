'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { api, describeError } from '@/lib/api';

export default function RegisterPage() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const v = formToObject(e.currentTarget);
    try {
      const res = await api<{ message: string }>('/institutes', {
        body: { ...v, slug: (v.slug ?? '').toLowerCase(), acceptTerms: v.acceptTerms === 'on' },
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
      <main className={styles.page}>
        <h1>Thanks for registering</h1>
        <p role="status">{done}</p>
        <p>
          <Link href="/login">Go to sign in</Link>
        </p>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <h1>Create your workspace</h1>
      <p className={styles.muted}>
        For private tuition teachers. Our team approves each new workspace.
      </p>
      <form className={styles.form} onSubmit={onSubmit}>
        <Field label="Your name" name="fullName" required autoComplete="name" />
        <Field label="Tuition name" name="name" required hint="e.g. Sharma Maths Classes" />
        <Field
          label="Workspace name"
          name="slug"
          required
          hint="3–40 lowercase letters, numbers or hyphens. Students will use it in your sign-up link."
        />
        <Field label="Subject" name="subject" />
        <Field label="Phone" name="contactPhone" type="tel" autoComplete="tel" />
        <Field label="Email" name="email" type="email" required autoComplete="email" />
        <Field
          label="Password"
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          hint="At least 10 characters."
        />
        <label className={styles.checkRow}>
          <input type="checkbox" name="acceptTerms" required />
          <span>I accept the terms of service and privacy policy.</span>
        </label>
        <FormError message={error} />
        <button className={styles.button} disabled={busy}>
          {busy ? 'Registering…' : 'Register'}
        </button>
      </form>
    </main>
  );
}
