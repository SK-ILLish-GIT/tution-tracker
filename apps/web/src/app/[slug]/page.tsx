'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { TuitionPreview, type PublicTuition } from '@/features/public/TuitionPreview';
import { Brand } from '@/components/Brand';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

// A teacher's public page: who they are and what they teach, then a way to ask to join. A student with a
// profile asks in one tap; a new student makes a profile here. Either way the teacher approves.
export default function TuitionPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { signUpStudent, request, user, institute, loading } = useAuth();
  const [info, setInfo] = useState<PublicTuition | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<PublicTuition>(`/public/institutes/${encodeURIComponent(slug)}`)
      .then(setInfo)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        else toast.error(describeError(err));
      });
  }, [slug]);

  // Already in this tuition: go in.
  useEffect(() => {
    if (!loading && user?.role === 'student' && institute?.slug === slug)
      router.replace(`/${slug}/student`);
  }, [loading, user, institute, slug, router]);

  async function ask() {
    setBusy(true);
    try {
      const res = await request<{ status: 'pending' | 'member' }>('/me/join', { body: { slug } });
      toast.success(
        res.status === 'member' ? 'You are in' : 'Request sent. Your teacher will approve it',
      );
      router.push('/me');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_MEMBER') return router.push('/me');
      toast.error(describeError(err));
      setBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try {
      const s = await signUpStudent({ ...v, slug });
      if (s.pending || !s.institute) {
        toast.success('Request sent. Your teacher will approve it');
        router.push('/me');
      } else {
        router.push(`/${slug}/student`);
      }
    } catch (err) {
      toast.error(describeError(err));
      setBusy(false);
    }
  }

  if (missing) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-2xl font-semibold">Tuition not found</h1>
        <p className="mt-1 text-sm text-muted-foreground">Check the link your teacher gave you.</p>
      </main>
    );
  }
  const signedIn = !loading && (user?.role === 'student' || user?.role === 'person');

  return (
    <main className="mx-auto grid max-w-5xl items-start gap-6 px-5 py-8 sm:py-12 md:grid-cols-2 md:gap-10">
      <Link href="/?for=student" className="mx-auto flex md:col-span-2">
        <Brand />
      </Link>
      {info === null ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <div className="clay-panel bg-lavender p-5 sm:p-7">
          <TuitionPreview info={info} />
        </div>
      )}

      {signedIn ? (
        <Card className="space-y-3 p-4">
          <p className="text-sm">
            Signed in as <b>{user!.fullName}</b>
            <span className="block text-xs text-muted-foreground">{user!.email}</span>
          </p>
          <Button className="w-full" disabled={busy || !info} onClick={ask}>
            {busy ? 'Sending…' : `Ask to join ${info?.name ?? ''}`}
          </Button>
          <p className="text-xs text-muted-foreground">
            Your teacher approves new students. Your name and phone are shared with them.
          </p>
          <p className="text-xs text-muted-foreground">
            Not you?{' '}
            <Link href="/login" className="font-medium text-primary">
              Sign in with a different account
            </Link>
          </p>
        </Card>
      ) : (
        <form
          onSubmit={onSubmit}
          className="clay-panel space-y-4 p-5 sm:p-7"
          aria-label="Create your profile"
        >
          <div>
            <h1 className="text-2xl font-semibold">Create your profile</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              One profile for all your tuitions. Your teacher approves your request to join.
            </p>
          </div>
          {[
            ['fullName', 'Your name', 'text', 'name', true],
            ['email', 'Email', 'email', 'email', true],
            ['phone', 'Phone', 'tel', 'tel', true],
            ['password', 'Password (at least 10 characters)', 'password', 'new-password', true],
            ['guardianName', 'Guardian name (optional)', 'text', 'off', false],
            ['guardianPhone', 'Guardian phone (optional)', 'tel', 'off', false],
          ].map(([name, label, type, auto, required]) => (
            <div key={String(name)} className="space-y-1.5">
              <Label htmlFor={String(name)}>{label}</Label>
              <Input
                id={String(name)}
                name={String(name)}
                type={String(type)}
                autoComplete={String(auto)}
                required={Boolean(required)}
                minLength={name === 'password' ? 10 : undefined}
              />
            </div>
          ))}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Sending…' : 'Create profile and ask to join'}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Already have a profile?{' '}
            <Link href={`/login?workspace=${slug}`} className="font-medium text-primary">
              Sign in
            </Link>
          </p>
        </form>
      )}
    </main>
  );
}
