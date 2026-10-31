'use client';

import {
  BookOpen,
  CalendarDays,
  CreditCard,
  Megaphone,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useAuth } from '@/lib/auth';
import { scheduleText, type ScheduleRule } from '@/lib/format';
import { basePath } from '@/lib/paths';

interface Hit {
  type: 'student' | 'batch';
  id: string;
  title: string;
  sub: string;
}

interface StudentRes {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  activeBatches: number;
}

interface BatchRes {
  id: string;
  name: string;
  status: string;
  activeStudents: number;
  schedule: ScheduleRule[];
}

const RECENT_KEY = 'search-recent';

function readRecent(): Hit[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as Hit[];
  } catch {
    return [];
  }
}

// Teacher search: students and batches, plus quick links when the box is empty. Ctrl or ⌘ + K opens it.
export function SearchSheet() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request } = useAuth();
  const base = basePath(slug, 'teacher');
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [batches, setBatches] = useState<BatchRes[]>([]);
  const [students, setStudents] = useState<StudentRes[]>([]);
  const [recent, setRecent] = useState<Hit[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setStudents([]);
    setRecent(readRecent());
    request<{ batches: BatchRes[] }>('/batches')
      .then((r) => setBatches(r.batches))
      .catch(() => undefined);
  }, [open, request]);

  useEffect(() => {
    const term = q.trim();
    if (!open || term.length < 2) return setStudents([]);
    const t = setTimeout(() => {
      request<{ students: StudentRes[] }>(`/students?pageSize=6&q=${encodeURIComponent(term)}`)
        .then((r) => setStudents(r.students))
        .catch(() => undefined);
    }, 200);
    return () => clearTimeout(t);
  }, [q, open, request]);

  const hits: Hit[] = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (term.length < 2) return [];
    const bs = batches
      .filter((b) => b.name.toLowerCase().includes(term))
      .slice(0, 5)
      .map<Hit>((b) => ({
        type: 'batch',
        id: b.id,
        title: b.name,
        sub: `${b.activeStudents} students · ${scheduleText(b.schedule)}${b.status === 'archived' ? ' · archived' : ''}`,
      }));
    const ss = students.map<Hit>((s) => ({
      type: 'student',
      id: s.id,
      title: s.fullName,
      sub: `${s.phone ?? s.email} · ${s.activeBatches === 0 ? 'not in a batch' : `${s.activeBatches} batch${s.activeBatches > 1 ? 'es' : ''}`}`,
    }));
    return [...ss, ...bs];
  }, [q, batches, students]);

  const go = useCallback(
    (h: Hit) => {
      try {
        const next = [
          h,
          ...readRecent().filter((r) => !(r.type === h.type && r.id === h.id)),
        ].slice(0, 5);
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // Storage can be blocked; the search still works.
      }
      setOpen(false);
      router.push(h.type === 'student' ? `${base}/students/${h.id}` : `${base}/batches/${h.id}`);
    },
    [router, base],
  );

  const shortcuts = [
    { label: 'Take attendance', href: `${base}/classes`, icon: CalendarDays },
    { label: 'Students waiting for a batch', href: `${base}/batches/unassigned`, icon: UserPlus },
    { label: 'Record a payment', href: `${base}/fees`, icon: CreditCard },
    { label: 'Post a notice', href: `${base}/notices`, icon: Megaphone },
  ];
  const typing = q.trim().length >= 2;

  return (
    <>
      <Button variant="ghost" size="icon" aria-label="Search" onClick={() => setOpen(true)}>
        <Search className="h-5 w-5" />
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="top"
          className="mx-auto max-h-[88vh] max-w-xl overflow-y-auto rounded-b-2xl"
        >
          <SheetHeader>
            <SheetTitle className="sr-only">Search</SheetTitle>
            <SheetDescription className="sr-only">Find a student or a batch</SheetDescription>
          </SheetHeader>
          <div className="relative mt-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hits[0]) go(hits[0]);
              }}
              placeholder="Search students and batches"
              aria-label="Search students and batches"
              className="h-11 pl-9"
            />
          </div>

          {typing ? (
            hits.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No student or batch matches “{q.trim()}”.
              </p>
            ) : (
              <ul className="mt-3 divide-y rounded-xl border" aria-label="Results">
                {hits.map((h) => (
                  <li key={`${h.type}-${h.id}`}>
                    <button
                      type="button"
                      onClick={() => go(h)}
                      className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-accent"
                    >
                      {h.type === 'student' ? (
                        <Users className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      ) : (
                        <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{h.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {h.sub}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className="mt-4 space-y-4">
              {recent.length > 0 && (
                <section aria-label="Recent">
                  <div className="mb-1 flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-muted-foreground">Recent</h3>
                    <button
                      type="button"
                      className="text-xs text-muted-foreground"
                      onClick={() => {
                        try {
                          localStorage.removeItem(RECENT_KEY);
                        } catch {
                          // Ignore storage errors.
                        }
                        setRecent([]);
                      }}
                    >
                      Clear
                    </button>
                  </div>
                  <ul className="divide-y rounded-xl border">
                    {recent.map((h) => (
                      <li key={`${h.type}-${h.id}`}>
                        <button
                          type="button"
                          onClick={() => go(h)}
                          className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-accent"
                        >
                          {h.type === 'student' ? (
                            <Users className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                          ) : (
                            <BookOpen
                              className="h-4 w-4 shrink-0 text-muted-foreground"
                              aria-hidden
                            />
                          )}
                          <span className="truncate text-sm">{h.title}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section aria-label="Shortcuts">
                <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Shortcuts</h3>
                <ul className="divide-y rounded-xl border">
                  {shortcuts.map((s) => (
                    <li key={s.href}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          router.push(s.href);
                        }}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-accent"
                      >
                        <s.icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        {s.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
