'use client';

import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Brand } from '@/components/Brand';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { basePath } from '@/lib/paths';

// Signed-in visitors can return to their workspace instead of registering again.
function AccountLinks({ student }: { student: boolean }) {
  const { user, institute } = useAuth();
  const back =
    user?.role === 'person'
      ? { href: '/me', label: 'Open your account' }
      : user && institute
        ? { href: basePath(institute.slug, user.role), label: `Open ${institute.name}` }
        : null;
  if (back) {
    return (
      <Button asChild className="lg:ml-8 lg:max-w-52">
        <Link href={back.href}>
          <span className="truncate">{back.label}</span>
        </Link>
      </Button>
    );
  }
  return (
    <>
      <Link
        href={student ? '/login?as=student' : '/login'}
        className="px-2 py-2.5 text-sm font-extrabold text-foreground hover:text-primary lg:ml-10"
      >
        Sign in
      </Link>
      <Button asChild>
        <Link href={student ? '/signup' : '/register'}>
          {student ? 'Create profile' : 'Start free'}
        </Link>
      </Button>
    </>
  );
}

export function LandingNav({ audience = 'teacher' }: { audience?: 'teacher' | 'student' }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const student = audience === 'student';
  const links = [
    { href: student ? '#join' : '#how', label: student ? 'How to join' : 'How it works' },
    { href: '#features', label: 'Features' },
    ...(student
      ? []
      : [
          { href: '#pricing', label: 'Pricing' },
          { href: '#demo', label: 'Book a demo' },
        ]),
  ];
  return (
    <header className="sticky top-0 z-30 mx-auto max-w-[75rem] px-4 pt-3 sm:px-6 sm:pt-4">
      <div
        className="clay-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6 sm:py-3"
        onKeyDown={(e) => {
          if (open && e.key === 'Escape') {
            setOpen(false);
            toggle.current?.focus();
          }
        }}
      >
        <Link href="/" className="flex" onClick={() => setOpen(false)}>
          <Brand />
        </Link>
        <button
          ref={toggle}
          type="button"
          aria-label="Toggle menu"
          aria-expanded={open}
          aria-controls="landing-links"
          onClick={() => setOpen(!open)}
          className="clay-icon h-10 w-10 rounded-xl bg-skyblue lg:hidden"
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav
          id="landing-links"
          aria-label="Main"
          className={`${open ? 'flex' : 'hidden'} w-full flex-col gap-1 pb-2 lg:flex lg:w-auto lg:flex-row lg:items-center lg:gap-5 lg:pb-0`}
        >
          {links.map(({ href, label }) => (
            <a
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              className="rounded-xl px-2 py-2.5 text-sm font-bold text-muted-foreground hover:bg-lavender hover:text-foreground"
            >
              {label}
            </a>
          ))}
          <AccountLinks student={student} />
        </nav>
      </div>
    </header>
  );
}
