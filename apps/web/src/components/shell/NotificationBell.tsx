'use client';

import { Bell } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { basePath } from '@/lib/paths';

interface Note {
  id: string;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
}

const POLL_MS = 30_000;

function ago(iso: string, timeZone: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { timeZone, day: 'numeric', month: 'short' });
}

// Popover on a computer, bottom sheet on a phone.
export function NotificationBell() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request, user, timeZone } = useAuth();
  const wide = useMediaQuery('(min-width: 768px)');
  const [notes, setNotes] = useState<Note[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await request<{ notifications: Note[]; unreadCount: number }>(
        '/notifications?limit=15',
      );
      setNotes(res.notifications);
      setUnread(res.unreadCount);
    } catch {
      // A failed refresh keeps the last list.
    }
  }, [request]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function go(n: Note) {
    setOpen(false);
    if (!n.read) {
      setNotes((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      await request(`/notifications/${n.id}/read`, { body: {} }).catch(() => undefined);
    }
    if (user && user.role !== 'person')
      router.push(basePath(slug, user.role) + (n.link === '/' ? '' : n.link));
  }

  async function readAll() {
    setNotes((list) => list.map((x) => ({ ...x, read: true })));
    setUnread(0);
    await request('/notifications/read-all', { body: {} }).catch(() => undefined);
  }

  const trigger = (
    <Button
      onClick={wide ? undefined : () => setOpen(true)}
      variant="ghost"
      size="icon"
      className="relative"
      aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
    >
      <Bell className="h-5 w-5" />
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Button>
  );

  const list = (
    <>
      {unread > 0 && (
        <Button variant="link" size="sm" className="h-auto self-end p-0" onClick={readAll}>
          Mark all read
        </Button>
      )}
      {notes.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">You are all caught up 🎉</p>
      ) : (
        <ul className="-mx-2 max-h-[60vh] overflow-y-auto">
          {notes.map((n) => (
            <li key={n.id}>
              <button
                onClick={() => void go(n)}
                className={cn(
                  'flex w-full flex-col gap-0.5 rounded-md px-2 py-2.5 text-left text-sm hover:bg-accent',
                  !n.read && 'bg-accent/60',
                )}
              >
                <span className="font-medium">{n.title}</span>
                <span className="text-muted-foreground">{n.body}</span>
                <span className="text-xs text-muted-foreground">{ago(n.createdAt, timeZone)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  if (wide) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent align="end" className="flex w-96 flex-col gap-2">
          <p className="font-semibold">Notifications</p>
          {list}
        </PopoverContent>
      </Popover>
    );
  }
  return (
    <>
      {trigger}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="flex max-h-[85vh] flex-col gap-2 rounded-t-2xl">
          <SheetHeader>
            <SheetTitle>Notifications</SheetTitle>
            <SheetDescription className="sr-only">Your latest updates</SheetDescription>
          </SheetHeader>
          {list}
        </SheetContent>
      </Sheet>
    </>
  );
}
