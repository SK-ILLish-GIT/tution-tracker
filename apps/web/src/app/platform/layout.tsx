'use client';

import {
  BarChart3,
  History,
  LayoutDashboard,
  LogOut,
  Moon,
  Receipt,
  School,
  Sun,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { APP_NAME } from '@/lib/config';
import { clearPlatformToken } from '@/lib/platform';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/platform', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/platform/tuitions', label: 'Tuitions', icon: School },
  { href: '/platform/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/platform/billing', label: 'Billing', icon: Receipt },
  { href: '/platform/activity', label: 'Activity', icon: History },
] as const;

const isActive = (pathname: string, href: string) =>
  href === '/platform' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

// The super-admin area: a sidebar on a computer, tabs along the bottom on a phone.
export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (pathname === '/platform/login') return <>{children}</>;

  const dark = mounted && resolvedTheme === 'dark';
  const signOut = () => {
    clearPlatformToken();
    router.push('/platform/login');
  };

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <a className="skip-link no-print" href="#main">
        Skip to content
      </a>

      <aside className="no-print hidden border-r bg-card md:block">
        <div className="sticky top-0 flex h-screen flex-col gap-1 p-4">
          <div className="mb-4 px-2">
            <div className="text-lg font-bold text-primary">{APP_NAME}</div>
            <div className="text-sm text-muted-foreground">Platform</div>
          </div>
          <nav aria-label="Platform" className="flex flex-col gap-1">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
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
          <Button variant="ghost" className="mt-auto justify-start gap-3 px-3" onClick={signOut}>
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-background/95 px-4 backdrop-blur">
          <div className="md:invisible">
            <div className="font-bold text-primary">{APP_NAME}</div>
            <div className="text-xs text-muted-foreground">Platform</div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={() => setTheme(dark ? 'light' : 'dark')}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Sign out"
              onClick={signOut}
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-4 pb-28 pt-4 md:pb-10">
          {children}
        </main>
      </div>

      <nav
        aria-label="Platform"
        className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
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
      </nav>
    </div>
  );
}
