'use client';

import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Brand } from '@/components/Brand';
import { useAuth } from '@/lib/auth';
import { APP_NAME } from '@/lib/config';
import { basePath, isStaff } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { isActive, NAV } from './nav';
import { NotificationBell } from './NotificationBell';
import { ProfileMenu } from './ProfileMenu';
import { SearchSheet } from './SearchSheet';
import { TuitionSwitcher } from './TuitionSwitcher';

function Banners() {
  const { institute } = useAuth();
  if (!institute) return null;
  const msg =
    institute.approvalStatus === 'pending'
      ? 'Your workspace is awaiting approval. You can sign in, but you cannot create batches and students cannot sign up yet.'
      : institute.approvalStatus === 'rejected'
        ? 'Your workspace registration was not approved. Please contact support.'
        : institute.status === 'suspended'
          ? 'This workspace is read-only. You can view your data but not change it.'
          : null;
  if (!msg) return null;
  return (
    <p
      role="status"
      className="mb-4 rounded-md bg-[var(--warn-bg)] px-4 py-3 text-sm text-[var(--warn)]"
    >
      {msg}
    </p>
  );
}

// Shell for every signed-in screen: sign-in gate, sidebar (computer), bottom bar (phone), header.
export function AppShell({
  area,
  children,
}: {
  area: 'staff' | 'student';
  children: React.ReactNode;
}) {
  const { slug } = useParams<{ slug: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const { loading, user, institute, switchTuition } = useAuth();
  const tried = useRef<string | null>(null);
  // Admin and teacher share the staff area; what they see depends on the view they are in.
  const inArea = area === 'student' ? user?.role === 'student' : isStaff(user?.role);

  useEffect(() => {
    if (loading) return;
    if (!user) return void router.replace(`/login?workspace=${slug}`);
    // A profile that is not in any tuition has no workspace to show: send it to its own page.
    if (user.role === 'person') return void router.replace('/me');
    if (institute?.slug !== slug) {
      // A student who follows a link into another of their own tuitions is moved there, not signed out.
      if (user.role === 'student') {
        if (tried.current !== slug) {
          tried.current = slug;
          switchTuition(slug).catch(() => router.replace(`/login?workspace=${slug}`));
        }
      } else {
        router.replace(`/login?workspace=${slug}`);
      }
      return;
    }
    if (!inArea) router.replace(basePath(slug, user.role));
  }, [loading, user, institute, slug, inArea, router, switchTuition]);

  if (
    loading ||
    !user ||
    user.role === 'person' ||
    !institute ||
    institute.slug !== slug ||
    !inArea
  ) {
    return (
      <main className="mx-auto max-w-5xl p-6">
        <p role="status">Loading…</p>
      </main>
    );
  }

  const base = basePath(slug, user.role);
  const items = NAV[user.role];
  const tabs = items.filter((i) => i.tab);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <a className="skip-link no-print" href="#main">
        Skip to content
      </a>

      <aside className="no-print hidden min-w-0 p-4 pr-1 md:block">
        <div className="clay-panel sticky top-4 flex max-h-[calc(100dvh-2rem)] flex-col gap-5 overflow-y-auto px-3 py-5">
          <Link href={base} className="flex px-2">
            <Brand />
          </Link>
          <nav aria-label="Main" className="flex flex-col gap-2">
            {items.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, base, href);
              return (
                <Link
                  key={href}
                  href={base + href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-3 rounded-xl border-2 px-3 py-3 font-bold text-foreground transition-colors',
                    active ? 'border-ink bg-skyblue' : 'border-transparent hover:bg-lavender',
                  )}
                >
                  <Icon className="h-5 w-5" aria-hidden /> {label}
                </Link>
              );
            })}
          </nav>
          <div className="border-t px-2 pt-4">
            <div className="truncate font-bold">{user.fullName}</div>
            <div className="text-sm capitalize text-muted-foreground">{user.role}</div>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="no-print sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b-2 border-ink bg-card px-4 py-2 md:top-4 md:mx-6 md:mt-4 md:rounded-2xl md:border-2 md:shadow-[3px_3px_0_var(--shadow-ink)]">
          {area === 'student' ? (
            <TuitionSwitcher />
          ) : (
            <div className="min-w-0">
              <div className="font-display text-xl font-semibold leading-tight md:hidden">
                {APP_NAME}
              </div>
              <div className="truncate text-xs text-muted-foreground md:font-display md:text-xl md:font-semibold md:text-foreground">
                {institute.name}
                {user.roles && user.roles.length > 1 && (
                  <span className="ml-1 rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
                    {user.role === 'admin' ? 'Admin view' : 'Teacher view'}
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-1">
            {area === 'staff' && <SearchSheet />}
            <NotificationBell />
            <ProfileMenu />
          </div>
        </header>

        <main
          id="main"
          tabIndex={-1}
          className="mx-auto max-w-5xl px-4 pb-28 pt-6 md:px-6 md:pb-12 md:pt-8"
        >
          <Banners />
          {children}
        </main>
      </div>

      <nav
        aria-label="Main"
        className="no-print fixed inset-x-0 bottom-0 z-30 flex gap-1 border-t-2 border-ink bg-card px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, base, href);
          return (
            <Link
              key={href}
              href={base + href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'my-1 flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl border-2 text-[11px] font-extrabold min-[375px]:text-xs',
                active
                  ? 'border-ink bg-skyblue text-foreground'
                  : 'border-transparent text-muted-foreground',
              )}
            >
              <Icon className="h-5 w-5" />
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
