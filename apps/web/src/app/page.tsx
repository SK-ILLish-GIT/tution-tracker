import Link from 'next/link';
import { ThemeToggle } from '@/components/ThemeToggle';
import styles from '@/components/ui.module.css';
import { APP_NAME } from '@/lib/config';

export default function Home() {
  return (
    <main className={styles.page}>
      <h1>{APP_NAME}</h1>
      <p className={styles.muted}>Attendance and monthly fees for private tuition teachers.</p>
      <div className={styles.card}>
        <p>
          <Link href="/login">Sign in</Link> to your workspace.
        </p>
        <p>
          Teacher? <Link href="/register">Create your workspace</Link>. New workspaces are approved
          by our team before they go live.
        </p>
        <p className={styles.hint}>
          Student? Ask your teacher for their sign-up link, which looks like{' '}
          <code>/your-teacher-name</code>.
        </p>
      </div>
      <p>
        <ThemeToggle />
      </p>
    </main>
  );
}
