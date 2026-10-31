'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { api, ApiError, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Profile {
  name: string;
  slug: string;
  subject: string | null;
  contactPhone: string | null;
}

// A teacher's public page: their profile plus the student sign-up form.
export default function WorkspacePage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { signUpStudent } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Profile>(`/public/institutes/${encodeURIComponent(slug)}`)
      .then(setProfile)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        else setError(describeError(err));
      });
  }, [slug]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signUpStudent({ ...formToObject(e.currentTarget), slug });
      router.push(`/${slug}/student`);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  if (missing) {
    return (
      <main className={styles.page}>
        <h1>Workspace not found</h1>
        <p className={styles.muted}>Check the link your teacher gave you.</p>
      </main>
    );
  }
  if (!profile) {
    return (
      <main className={styles.page}>
        <p role="status">{error ?? 'Loading…'}</p>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <h1>{profile.name}</h1>
      <p className={styles.muted}>
        {[profile.subject, profile.contactPhone].filter(Boolean).join(' · ')}
      </p>
      <h2>Student sign-up</h2>
      <form className={styles.form} onSubmit={onSubmit}>
        <Field label="Your name" name="fullName" required autoComplete="name" />
        <Field label="Email" name="email" type="email" required autoComplete="email" />
        <Field label="Phone" name="phone" type="tel" required autoComplete="tel" />
        <Field
          label="Password"
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          hint="At least 10 characters."
        />
        <Field label="Guardian name (optional)" name="guardianName" />
        <Field label="Guardian phone (optional)" name="guardianPhone" type="tel" />
        <FormError message={error} />
        <button className={styles.button} disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p className={styles.muted}>
        Already signed up? <Link href={`/login?workspace=${slug}`}>Sign in</Link>
      </p>
    </main>
  );
}
