'use client';

import { MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useAuth } from '@/lib/auth';
import { APP_NAME } from '@/lib/config';
import { basePath, type Role } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { isActive, NAV } from './nav';
import { NotificationBell } from './NotificationBell';
import { ProfileMenu } from './ProfileMenu';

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
export function AppShell({ role, children }: { role: Role; children: React.ReactNode }) {
  const { slug } = useParams<{ slug: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const { loading, user, institute } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user || institute?.slug !== slug) router.replace(`/login?workspace=${slug}`);
    else if (user.role !== role) router.replace(basePath(slug, user.role));
  }, [loading, user, institute, slug, role, router]);

  if (loading || !user || !institute || institute.slug !== slug || user.role !== role) {
    return (
      <main className="mx-auto max-w-5xl p-6">
        <p role="status">Loading…</p>
      </main>
    );
  }

  const base = basePath(slug, role);
  const items = NAV[role];
  const tabs = items.filter((i) => i.tab);
  const more = items.filter((i) => !i.tab);
  const moreActive = more.some((i) => isActive(pathname, base, i.href));

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <a className="skip-link no-print" href="#main">
        Skip to content
      </a>

      <aside className="no-print hidden border-r bg-card md:block">
        <div className="sticky top-0 flex h-screen flex-col gap-1 p-4">
          <div className="mb-4 px-2">
            <div className="text-lg font-bold text-primary">{APP_NAME}</div>
            <div className="truncate text-sm text-muted-foreground">{institute.name}</div>
          </div>
          <nav aria-label="Main" className="flex flex-col gap-1">
            {items.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, base, href);
              return (
                <Link
                  key={href}
                  href={base + href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-accent',
                    active && 'bg-accent text-accent-foreground',
                  )}
                >
                  <Icon className="h-4 w-4" /> {label}
                </Link>
              );
            })}
          </nav>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-background/95 px-4 backdrop-blur">
          <div className="min-w-0 md:invisible">
            <div className="font-bold text-primary">{APP_NAME}</div>
            <div className="truncate text-xs text-muted-foreground">{institute.name}</div>
          </div>
          <div className="flex items-center gap-1">
            <NotificationBell />
            <ProfileMenu />
          </div>
        </header>

        <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-4 pb-28 pt-4 md:pb-10">
          <Banners />
          {children}
        </main>
      </div>

      <nav
        aria-label="Main"
        className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, base, href);
          return (
            <Link
              key={href}
              href={base + href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium',
                active ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              <Icon className="h-5 w-5" />
              {label}
            </Link>
          );
        })}
        {more.length > 0 && (
          <button
            onClick={() => setMoreOpen(true)}
            className={cn(
              'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium',
              moreActive ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            <MoreHorizontal className="h-5 w-5" />
            More
          </button>
        )}
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl">
          <SheetHeader>
            <SheetTitle>More</SheetTitle>
            <SheetDescription className="sr-only">Other screens</SheetDescription>
          </SheetHeader>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {more.map(({ href, label, icon: Icon }) => (
              <Button
                key={href}
                asChild
                variant="secondary"
                className="h-auto flex-col gap-1 py-4"
                onClick={() => setMoreOpen(false)}
              >
                <Link href={base + href}>
                  <Icon className="h-5 w-5" /> {label}
                </Link>
              </Button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
