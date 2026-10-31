'use client';

import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { NotificationBell } from '@/components/NotificationBell';
import { ThemeToggle } from '@/components/ThemeToggle';
import styles from '@/components/ui.module.css';
import { useAuth } from '@/lib/auth';
import { APP_NAME } from '@/lib/config';

// Shell for every signed-in screen: sign-in gate, header, status banners and navigation.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { slug } = useParams<{ slug: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const { loading, user, institute, signOut } = useAuth();

  useEffect(() => {
    if (!loading && (!user || institute?.slug !== slug)) router.replace(`/login?workspace=${slug}`);
  }, [loading, user, institute, slug, router]);

  if (loading || !user || !institute || institute.slug !== slug) {
    return (
      <main className={`${styles.page} ${styles.wide}`}>
        <p role="status">Loading…</p>
      </main>
    );
  }

  const base = `/${slug}/app`;
  const links =
    user.role === 'teacher'
      ? [
          [base, 'Home'],
          [`${base}/batches`, 'Batches'],
          [`${base}/students`, 'Students'],
          [`${base}/fees`, 'Fees'],
          [`${base}/notices`, 'Notices'],
          [`${base}/holidays`, 'Holidays'],
          [`${base}/billing`, 'Billing'],
        ]
      : [
          [base, 'Home'],
          [`${base}/attendance`, 'Attendance'],
          [`${base}/fees`, 'Fees'],
          [`${base}/notices`, 'Notices'],
        ];
  const isActive = (href: string) =>
    href === base ? pathname === base : pathname.startsWith(href);

  return (
    <div className={`${styles.page} ${styles.wide}`}>
      <a className="skip-link no-print" href="#main">
        Skip to content
      </a>
      <header className={`${styles.row} no-print`}>
        <div>
          <strong>{APP_NAME}</strong>
          <div className={styles.muted}>{institute.name}</div>
        </div>
        <div className={styles.row}>
          <span className={styles.muted}>{user.fullName}</span>
          <NotificationBell />
          <ThemeToggle />
          <button
            className={styles.secondary}
            onClick={() => signOut().then(() => router.push('/login'))}
          >
            Sign out
          </button>
        </div>
      </header>

      <nav className={`${styles.nav} no-print`} aria-label="Main">
        {links.map(([href, label]) => (
          <Link
            key={href}
            href={href!}
            className={`${styles.navLink} ${isActive(href!) ? styles.navLinkActive : ''}`}
            aria-current={isActive(href!) ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>

      {institute.approvalStatus === 'pending' && (
        <p className={styles.banner} role="status">
          Your workspace is awaiting approval. You can sign in, but you cannot create batches and
          students cannot sign up yet.
        </p>
      )}
      {institute.approvalStatus === 'rejected' && (
        <p className={styles.banner} role="status">
          Your workspace registration was not approved. Please contact support.
        </p>
      )}
      {institute.status === 'suspended' && (
        <p className={styles.banner} role="status">
          This workspace is read-only. You can view your data but not change it.
        </p>
      )}

      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
