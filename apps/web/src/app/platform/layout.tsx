'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ThemeToggle } from '@/components/ThemeToggle';
import styles from '@/components/ui.module.css';
import { APP_NAME } from '@/lib/config';
import { clearPlatformToken } from '@/lib/platform';

// Header and navigation for the super-admin area (the sign-in page has none).
export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  if (pathname === '/platform/login') return <>{children}</>;

  const links = [
    ['/platform', 'Teachers'],
    ['/platform/billing', 'Billing'],
  ] as const;

  return (
    <div className={`${styles.page} ${styles.wide}`}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className={styles.row}>
        <strong>{APP_NAME} · Platform</strong>
        <div className={styles.row}>
          <ThemeToggle />
          <button
            className={styles.secondary}
            onClick={() => {
              clearPlatformToken();
              router.push('/platform/login');
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <nav className={styles.nav} aria-label="Platform">
        {links.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className={`${styles.navLink} ${pathname === href ? styles.navLinkActive : ''}`}
            aria-current={pathname === href ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
