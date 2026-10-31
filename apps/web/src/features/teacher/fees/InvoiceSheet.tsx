'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import {
  formatDate,
  formatMoney,
  invoiceTitle,
  METHOD_LABEL,
  paiseToRupees,
  rupeesToPaise,
} from '@/lib/format';

export interface Invoice {
  id: string;
  kind: string;
  period: string | null;
  amountDue: number;
  paid: number;
  remaining: number;
  dueDate: string;
  status: string;
  overdue: boolean;
  student: { id: string; fullName: string };
  batch: { id: string; name: string };
}

interface Payment {
  id: string;
  amount: number;
  method: string;
  reference: string | null;
  receiptNo: string;
  receivedOn: string;
}

const selectClass =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// One invoice: what's owed, what's been paid, and the three things a teacher does about it.
export function InvoiceSheet({
  invoiceId,
  canWrite,
  onClose,
  onChanged,
}: {
  invoiceId: string | null;
  canWrite: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { request } = useAuth();
  const [data, setData] = useState<{ invoice: Invoice; payments: Payment[] } | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!invoiceId) return;
    try {
      setData(await request(`/invoices/${invoiceId}`));
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request, invoiceId]);

  useEffect(() => {
    setData(null);
    setRecording(false);
    void load();
  }, [load]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      onChanged();
      await load();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function record(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const amount = rupeesToPaise(v.amount);
    if (!amount) return toast.error('Enter the amount received');
    await act(
      () =>
        request(`/invoices/${invoiceId}/payments`, {
          body: {
            amount,
            method: v.method,
            reference: v.reference || undefined,
            receivedOn: v.receivedOn,
          },
        }),
      'Payment recorded',
    );
    setRecording(false);
  }

  const inv = data?.invoice;
  const open = inv && inv.status !== 'paid' && inv.status !== 'void';
  const daysLate =
    inv && inv.overdue
      ? Math.max(
          1,
          Math.round((Date.now() - new Date(`${inv.dueDate}T00:00:00`).getTime()) / 86400000),
        )
      : 0;

  return (
    <Sheet open={invoiceId !== null} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90vh] max-w-lg overflow-y-auto rounded-t-2xl"
      >
        <SheetHeader>
          <SheetTitle>{inv ? inv.student.fullName : 'Invoice'}</SheetTitle>
          <SheetDescription>
            {inv ? `${inv.batch.name} · ${invoiceTitle(inv.kind, inv.period)}` : 'Loading'}
          </SheetDescription>
        </SheetHeader>
        {!data || !inv ? (
          <Skeleton className="mt-4 h-40 w-full rounded-xl" />
        ) : (
          <div className="mt-4 space-y-4">
            <dl className="divide-y rounded-xl border text-sm">
              <div className="flex justify-between px-3 py-2">
                <dt className="text-muted-foreground">Fee</dt>
                <dd>{formatMoney(inv.amountDue)}</dd>
              </div>
              <div className="flex justify-between px-3 py-2">
                <dt className="text-muted-foreground">Paid</dt>
                <dd>{formatMoney(inv.paid)}</dd>
              </div>
              <div className="flex justify-between px-3 py-2 font-medium">
                <dt>Still due</dt>
                <dd className={inv.remaining > 0 ? 'text-destructive' : ''}>
                  {formatMoney(inv.remaining)}
                </dd>
              </div>
              <div className="px-3 py-2 text-xs text-muted-foreground">
                Due {formatDate(inv.dueDate)}
                {daysLate > 0 ? ` · ${daysLate} day${daysLate > 1 ? 's' : ''} late` : ''}
                {inv.status === 'void' ? ' · Cancelled' : ''}
              </div>
            </dl>

            {data.payments.length > 0 && (
              <section aria-label="Payments">
                <h3 className="mb-1 text-sm font-semibold">Payments</h3>
                <ul className="divide-y rounded-xl border text-sm">
                  {data.payments.map((p) => (
                    <li key={p.id} className="flex justify-between px-3 py-2">
                      <span>
                        {formatDate(p.receivedOn)} · {METHOD_LABEL[p.method]}
                        <span className="block text-xs text-muted-foreground">{p.receiptNo}</span>
                      </span>
                      <span>{formatMoney(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {canWrite && open && !recording && (
              <div className="grid gap-2">
                <Button onClick={() => setRecording(true)}>Record a payment</Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    act(() => request(`/invoices/${inv.id}/remind`, { body: {} }), 'Reminder sent')
                  }
                >
                  Send reminder
                </Button>
                {inv.paid === 0 && (
                  <Button
                    variant="ghost"
                    className="text-destructive"
                    disabled={busy}
                    onClick={() => {
                      if (confirm('Cancel this invoice? The student will no longer owe it.'))
                        void act(
                          () => request(`/invoices/${inv.id}/void`, { body: {} }),
                          'Invoice cancelled',
                        );
                    }}
                  >
                    Cancel invoice
                  </Button>
                )}
              </div>
            )}

            {canWrite && open && recording && (
              <form onSubmit={record} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="pamount">Received (₹)</Label>
                    <Input
                      id="pamount"
                      name="amount"
                      inputMode="decimal"
                      required
                      defaultValue={paiseToRupees(inv.remaining)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pmethod">Method</Label>
                    <select id="pmethod" name="method" className={selectClass} defaultValue="cash">
                      {['cash', 'upi', 'bank', 'other'].map((m) => (
                        <option key={m} value={m}>
                          {METHOD_LABEL[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="pdate">Date</Label>
                    <Input
                      id="pdate"
                      name="receivedOn"
                      type="date"
                      defaultValue={new Date().toLocaleDateString('en-CA')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pref">Reference</Label>
                    <Input id="pref" name="reference" placeholder="Optional" />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => setRecording(false)}>
                    Back
                  </Button>
                  <Button type="submit" className="flex-1" disabled={busy}>
                    Record payment
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
