'use client';

import { ChevronRight, Plus, Search, UserPlus, X } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney, scheduleText, type ScheduleRule } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BatchSheets } from './BatchSheets';

interface Batch {
  id: string;
  name: string;
  subject: string | null;
  status: string;
  monthlyFee: number;
  activeStudents: number;
  schedule: ScheduleRule[];
}

interface Overview {
  id: string;
  nextClassAt: string | null;
  dueAmount: number;
  lowAttendanceCount: number;
}

interface Student {
  id: string;
  fullName: string;
  email: string;
  activeBatches: number;
}

// Every batch as a card, with search across batches and students, and a nudge for new signups.
export function BatchesScreen() {
  const { slug } = useParams<{ slug: string }>();
  const { request } = useAuth();
  const base = `/${slug}/teacher`;
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [overview, setOverview] = useState<Record<string, Overview>>({});
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Student[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [b, w, o] = await Promise.all([
        request<{ batches: Batch[] }>('/batches'),
        request<{ total: number }>('/students?unassigned=true&pageSize=1'),
        request<{ batches: Overview[] }>('/batches/overview'),
      ]);
      setBatches(b.batches);
      setOverview(Object.fromEntries(o.batches.map((x) => [x.id, x])));
      setWaiting(w.total);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => {
      request<{ students: Student[] }>(`/students?pageSize=6&q=${encodeURIComponent(q.trim())}`)
        .then((r) => setFound(r.students))
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [q, request]);

  const needle = q.trim().toLowerCase();
  const visible = (batches ?? []).filter(
    (b) =>
      (showArchived ? b.status === 'archived' : b.status === 'active') &&
      (!needle || b.name.toLowerCase().includes(needle)),
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Batches</h1>
        <Button
          variant="ghost"
          size="icon"
          aria-label={searching ? 'Close search' : 'Search batches and students'}
          onClick={() => {
            setSearching((v) => !v);
            setQ('');
          }}
        >
          {searching ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
        </Button>
      </div>

      {searching && (
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search batches and students"
          aria-label="Search batches and students"
        />
      )}

      <div className="flex gap-2" role="group" aria-label="Show">
        {[
          ['Active', (batches ?? []).filter((b) => b.status === 'active').length, false],
          ['Archived', (batches ?? []).filter((b) => b.status === 'archived').length, true],
        ].map(([label, n, arch]) => (
          <button
            key={String(label)}
            type="button"
            aria-pressed={showArchived === arch}
            onClick={() => setShowArchived(arch as boolean)}
            className={cn(
              'rounded-full px-3 py-1 text-xs font-medium',
              showArchived === arch
                ? 'bg-accent text-accent-foreground'
                : 'bg-muted text-muted-foreground',
            )}
          >
            {label} {batches ? String(n) : ''}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {found.length > 0 && (
        <section aria-label="Students found">
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Students</h2>
          <ul className="space-y-2">
            {found.map((s) => (
              <li key={s.id}>
                <Link
                  href={`${base}/students/${s.id}`}
                  className="flex items-center justify-between rounded-xl border bg-card px-3 py-3 text-sm text-foreground hover:bg-accent"
                >
                  <span>
                    <span className="font-medium">{s.fullName}</span>
                    <span className="block text-xs text-muted-foreground">{s.email}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {waiting > 0 && !needle && (
        <Link
          href={`${base}/batches/unassigned`}
          className="flex items-center gap-3 rounded-2xl bg-accent px-4 py-3 text-accent-foreground"
        >
          <UserPlus className="h-5 w-5" aria-hidden />
          <span className="flex-1 text-sm font-medium">
            Not in a batch yet · {waiting} student{waiting > 1 ? 's' : ''}
          </span>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      )}

      {batches === null ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : visible.length === 0 ? (
        <Card className="p-5 text-sm text-muted-foreground">
          {needle ? 'No batch matches.' : 'No batches yet. Tap + to create your first one.'}
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {visible.map((b) => (
            <li key={b.id}>
              <Link
                href={`${base}/batches/${b.id}`}
                className="block h-full rounded-2xl border bg-card p-4 text-foreground hover:bg-accent"
              >
                {(() => {
                  const o = overview[b.id];
                  const chip =
                    o && o.dueAmount > 0
                      ? {
                          text: `${formatMoney(o.dueAmount)} due`,
                          cls: 'bg-destructive/15 text-destructive',
                        }
                      : o && o.lowAttendanceCount > 0
                        ? {
                            text: `${o.lowAttendanceCount} student${o.lowAttendanceCount > 1 ? 's' : ''} low`,
                            cls: 'bg-warning/15 text-warning',
                          }
                        : null;
                  return (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium">{b.name}</div>
                        {chip && (
                          <span
                            className={cn(
                              'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                              chip.cls,
                            )}
                          >
                            {chip.text}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {scheduleText(b.schedule)}
                      </div>
                      <div className="mt-3 text-sm">
                        {b.activeStudents} student{b.activeStudents === 1 ? '' : 's'}
                        <span className="text-muted-foreground">
                          {' · '}
                          {b.status === 'archived'
                            ? 'Archived'
                            : o?.nextClassAt
                              ? `Next ${new Date(o.nextClassAt).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
                              : 'No upcoming class'}
                        </span>
                      </div>
                    </>
                  );
                })()}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Button
        size="icon"
        aria-label="Add a batch or student"
        onClick={() => setAdding(true)}
        className="fixed bottom-20 right-4 z-20 h-14 w-14 rounded-full shadow-lg md:bottom-8 md:right-8"
      >
        <Plus className="h-6 w-6" />
      </Button>
      <BatchSheets open={adding} onOpenChange={setAdding} onDone={() => void load()} />
    </div>
  );
}
