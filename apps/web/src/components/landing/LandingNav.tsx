'use client';

import { School } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { APP_NAME } from '@/lib/config';
import { basePath } from '@/lib/paths';

// The top bar. Someone already signed in gets a way straight back to their tuition.
export function LandingNav({ audience = 'teacher' }: { audience?: 'teacher' | 'student' }) {
  const { user, institute } = useAuth();
  const back =
    user?.role === 'person'
      ? { href: '/me', label: 'Open your account' }
      : user && institute
        ? { href: basePath(institute.slug, user.role), label: `Open ${institute.name}` }
        : null;
  return (
    <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <School className="h-4 w-4" aria-hidden />
          </span>
          {APP_NAME}
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1">
          <a
            href={audience === 'student' ? '#join' : '#pricing'}
            className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            {audience === 'student' ? 'How to join' : 'Pricing'}
          </a>
          {back ? (
            <Button asChild size="sm" className="max-w-40">
              <Link href={back.href} className="truncate">
                {back.label}
              </Link>
            </Button>
          ) : (
            <Button asChild size="sm" variant="outline">
              <Link href={audience === 'student' ? '/login?as=student' : '/login'}>Sign in</Link>
            </Button>
          )}
        </nav>
      </div>
    </header>
  );
}
