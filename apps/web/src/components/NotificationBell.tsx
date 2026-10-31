'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import styles from './ui.module.css';

interface Note {
  id: string;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
}

const POLL_MS = 30_000;

function ago(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

// The bell in the header: unread count, the latest notifications, and a link to each one's screen.
export function NotificationBell() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request } = useAuth();
  const [notes, setNotes] = useState<Note[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await request<{ notifications: Note[]; unreadCount: number }>(
        '/notifications?limit=15',
      );
      setNotes(res.notifications);
      setUnread(res.unreadCount);
    } catch {
      // The bell is a convenience; a failed refresh just keeps the last list.
    }
  }, [request]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  // Close on an outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function go(n: Note) {
    setOpen(false);
    if (!n.read) {
      setNotes((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      await request(`/notifications/${n.id}/read`, { body: {} }).catch(() => undefined);
    }
    router.push(`/${slug}/app${n.link === '/' ? '' : n.link}`);
  }

  async function readAll() {
    setNotes((list) => list.map((x) => ({ ...x, read: true })));
    setUnread(0);
    await request('/notifications/read-all', { body: {} }).catch(() => undefined);
  }

  return (
    <div className={styles.bellWrap} ref={box}>
      <button
        className={styles.secondary}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        onClick={() => setOpen((v) => !v)}
      >
        🔔{unread > 0 && <span className={styles.bellCount}>{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className={styles.bellPanel} role="region" aria-label="Notifications">
          <div className={styles.row}>
            <strong>Notifications</strong>
            {unread > 0 && (
              <button className={styles.secondary} onClick={readAll}>
                Mark all read
              </button>
            )}
          </div>
          {notes.length === 0 ? (
            <p className={styles.muted}>Nothing yet.</p>
          ) : (
            <ul className={styles.list}>
              {notes.map((n) => (
                <li key={n.id}>
                  <button
                    className={`${styles.bellItem} ${n.read ? '' : styles.bellUnread}`}
                    onClick={() => void go(n)}
                  >
                    <strong>{n.title}</strong>
                    <span>{n.body}</span>
                    <span className={styles.hint}>{ago(n.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
