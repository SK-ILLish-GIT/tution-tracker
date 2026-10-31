'use client';

import { BellRing, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatMoney, invoiceTitle } from '@/lib/format';
import { cn } from '@/lib/utils';
import { InvoiceSheet, type Invoice } from './InvoiceSheet';

type Filter = 'overdue' | 'due' | 'partially_paid' | 'paid' | 'all';
const FILTERS: [Filter, string][] = [
  ['overdue', 'Overdue'],
  ['due', 'Due'],
  ['partially_paid', 'Part paid'],
  ['paid', 'Paid'],
  ['all', 'All'],
];

const daysLate = (dueDate: string) =>
  Math.max(1, Math.round((Date.now() - new Date(`${dueDate}T00:00:00`).getTime()) / 86400000));

function chipFor(i: Invoice): { text: string; cls: string } {
  if (i.status === 'paid') return { text: 'Paid', cls: 'bg-success/15 text-success' };
  if (i.status === 'void') return { text: 'Cancelled', cls: 'bg-muted text-muted-foreground' };
  if (i.status === 'pending_approval')
    return { text: 'Waiting for you', cls: 'bg-warning/15 text-warning' };
  if (i.overdue) {
    const n = daysLate(i.dueDate);
    return { text: `${n} day${n > 1 ? 's' : ''} late`, cls: 'bg-destructive/15 text-destructive' };
  }
  if (i.status === 'partially_paid')
    return { text: 'Part paid', cls: 'bg-warning/15 text-warning' };
  return {
    text: `Due ${formatDate(i.dueDate).replace(/ \d{4}$/, '')}`,
    cls: 'bg-muted text-muted-foreground',
  };
}

// All invoices, opened on the late ones. Tap one to see it, take a payment, or send a reminder.
export function InvoicesTab({
  canWrite,
  refreshKey,
  onChanged,
}: {
  canWrite: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { request } = useAuth();
  const [filter, setFilter] = useState<Filter>('overdue');
  const [items, setItems] = useState<Invoice[] | null>(null);
  const [counts, setCounts] = useState<Partial<Record<Filter, number>>>({});
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(30);
  const [openId, setOpenId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const qs = filter === 'all' ? '' : `status=${filter}&`;
      const r = await request<{ invoices: Invoice[] }>(`/invoices?${qs}pageSize=100`);
      setItems(r.invoices);
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request, filter]);

  useEffect(() => {
    setItems(null);
    setShown(30);
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    Promise.all(
      (['overdue', 'due', 'partially_paid'] as const).map((f) =>
        request<{ total: number }>(`/invoices?status=${f}&pageSize=1`).then(
          (r) => [f, r.total] as const,
        ),
      ),
    )
      .then((rows) => setCounts(Object.fromEntries(rows)))
      .catch(() => undefined);
  }, [request, refreshKey]);

  const needle = q.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (items ?? []).filter(
        (i) =>
          !needle ||
          i.student.fullName.toLowerCase().includes(needle) ||
          i.batch.name.toLowerCase().includes(needle),
      ),
    [items, needle],
  );

  async function remindAll() {
    const n = counts.overdue ?? 0;
    if (
      !confirm(
        `Send a reminder to every student with an overdue invoice (${n})? Anyone you already reminded today is skipped.`,
      )
    )
      return;
    setBusy(true);
    try {
      const r = await request<{ sent: number; skipped: number }>('/invoices/remind-overdue', {
        body: {},
      });
      toast.success(
        r.sent === 0
          ? 'Everyone was already reminded today'
          : `Sent ${r.sent} reminder${r.sent > 1 ? 's' : ''}${r.skipped ? `, skipped ${r.skipped}` : ''}`,
      );
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show invoices">
        {FILTERS.map(([f, label]) => {
          const n = counts[f];
          return (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-medium',
                filter === f
                  ? f === 'overdue'
                    ? 'bg-destructive/15 text-destructive'
                    : 'bg-accent text-accent-foreground'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {label}
              {n !== undefined ? ` ${n}` : ''}
            </button>
          );
        })}
      </div>

      {filter === 'overdue' && canWrite && (counts.overdue ?? 0) > 0 && (
        <Button variant="outline" className="w-full" disabled={busy} onClick={remindAll}>
          <BellRing className="mr-2 h-4 w-4" aria-hidden /> Remind all overdue ({counts.overdue})
        </Button>
      )}

      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search student or batch"
          className="pl-9"
          aria-label="Search invoices"
        />
      </div>

      {items === null ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : rows.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          {filter === 'overdue' && !needle ? 'Nobody is late 🎉' : 'No invoices here.'}
        </Card>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card">
          {rows.slice(0, shown).map((i) => {
            const chip = chipFor(i);
            return (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(i.id)}
                  className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-accent"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{i.student.fullName}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {i.batch.name} · {invoiceTitle(i.kind, i.period).replace('Fee for ', '')}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm">
                      {formatMoney(i.status === 'paid' ? i.amountDue : i.remaining)}
                    </span>
                    <span
                      className={cn(
                        'mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium',
                        chip.cls,
                      )}
                    >
                      {chip.text}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > shown && (
        <Button variant="ghost" className="w-full" onClick={() => setShown((n) => n + 30)}>
          Show more ({rows.length - shown})
        </Button>
      )}

      {canWrite && (
        <Button
          size="icon"
          aria-label="Record a payment"
          onClick={() => setPicking(true)}
          className="fixed bottom-20 right-4 z-20 h-14 w-14 rounded-full shadow-lg md:bottom-8 md:right-8"
        >
          <Plus className="h-6 w-6" />
        </Button>
      )}

      <PickStudent
        open={picking}
        onOpenChange={setPicking}
        onPick={(id) => {
          setPicking(false);
          setOpenId(id);
        }}
      />
      <InvoiceSheet
        invoiceId={openId}
        canWrite={canWrite}
        onClose={() => setOpenId(null)}
        onChanged={() => {
          onChanged();
          void load();
        }}
      />
    </div>
  );
}

// "+ Record a payment": find a student, then choose which of their open invoices it's for.
function PickStudent({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onPick: (invoiceId: string) => void;
}) {
  const { request } = useAuth();
  const [q, setQ] = useState('');
  const [students, setStudents] = useState<{ id: string; fullName: string }[]>([]);
  const [chosen, setChosen] = useState<{ id: string; fullName: string } | null>(null);
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setChosen(null);
    setInvoices(null);
  }, [open]);

  useEffect(() => {
    if (!open || chosen) return;
    const t = setTimeout(() => {
      request<{ students: { id: string; fullName: string }[] }>(
        `/students?status=active&pageSize=8${q ? `&q=${encodeURIComponent(q)}` : ''}`,
      )
        .then((r) => setStudents(r.students))
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [open, q, chosen, request]);

  useEffect(() => {
    if (!chosen) return;
    request<{ invoices: Invoice[] }>(`/invoices?studentId=${chosen.id}&pageSize=50`)
      .then((r) =>
        setInvoices(r.invoices.filter((i) => i.status !== 'paid' && i.status !== 'void')),
      )
      .catch((err) => toast.error(describeError(err)));
  }, [chosen, request]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[85vh] max-w-lg overflow-y-auto rounded-t-2xl"
      >
        <SheetHeader>
          <SheetTitle>{chosen ? chosen.fullName : 'Record a payment'}</SheetTitle>
          <SheetDescription>
            {chosen ? 'Which invoice is it for?' : 'Find the student who paid.'}
          </SheetDescription>
        </SheetHeader>
        {!chosen ? (
          <div className="mt-3 space-y-3">
            <Input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, email or phone"
              aria-label="Find a student"
            />
            <ul className="divide-y rounded-xl border">
              {students.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setChosen(s)}
                    className="w-full px-3 py-3 text-left text-sm hover:bg-accent"
                  >
                    {s.fullName}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : invoices === null ? (
          <Skeleton className="mt-3 h-24 w-full rounded-xl" />
        ) : invoices.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {chosen.fullName} has nothing to pay right now.
          </p>
        ) : (
          <ul className="mt-3 divide-y rounded-xl border">
            {invoices.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => onPick(i.id)}
                  className="flex w-full justify-between px-3 py-3 text-left text-sm hover:bg-accent"
                >
                  <span>
                    {i.batch.name}
                    <span className="block text-xs text-muted-foreground">
                      {invoiceTitle(i.kind, i.period)}
                    </span>
                  </span>
                  <span>{formatMoney(i.remaining)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {chosen && (
          <Button variant="ghost" className="mt-2" onClick={() => setChosen(null)}>
            Back
          </Button>
        )}
      </SheetContent>
    </Sheet>
  );
}
