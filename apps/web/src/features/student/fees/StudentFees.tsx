'use client';

import { dateKey } from '@/lib/dates';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PickMenu } from '@/components/PickMenu';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { cn } from '@/lib/utils';

interface Invoice {
  id: string;
  kind: string;
  period: string | null;
  amountDue: number;
  paid: number;
  remaining: number;
  dueDate: string;
  status: string;
  overdue: boolean;
  batch: { name: string };
  pendingClaim: { id: string; claimedAmount: number; method: string } | null;
  lastRejection: { reason: string | null } | null;
  payments: { id: string; amount: number; method: string; receiptNo: string }[];
}

interface Summary {
  outstanding: number;
  overdue: number;
  credit: number;
}

const METHODS = ['upi', 'cash', 'bank', 'other'];
const payable = (i: Invoice) =>
  (i.status === 'due' || i.status === 'partially_paid') && !i.pendingClaim;
const label = (i: Invoice) =>
  `${invoiceTitle(i.kind, i.period).replace('Fee for ', '')} · ${i.batch.name}`;

function chipFor(i: Invoice): { text: string; cls: string } {
  if (i.status === 'paid') return { text: 'Paid', cls: 'bg-success/15 text-success' };
  if (i.status === 'void') return { text: 'Cancelled', cls: 'bg-muted text-muted-foreground' };
  if (i.pendingClaim) return { text: 'Checking', cls: 'bg-warning/15 text-warning' };
  if (i.overdue) return { text: 'Overdue', cls: 'bg-destructive/15 text-destructive' };
  if (i.status === 'partially_paid')
    return { text: 'Part paid', cls: 'bg-warning/15 text-warning' };
  return {
    text: `Due ${formatDate(i.dueDate).replace(/ \d{4}$/, '')}`,
    cls: 'bg-muted text-muted-foreground',
  };
}

// "I paid": tell the teacher what you paid. They confirm it, and you get a receipt.
function PaySheet({
  invoices,
  initialId,
  onClose,
  onDone,
}: {
  invoices: Invoice[];
  initialId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { request, timeZone } = useAuth();
  const [id, setId] = useState<string | null>(initialId);
  const [method, setMethod] = useState('upi');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const invoice = invoices.find((i) => i.id === id) ?? null;

  useEffect(() => {
    setId(initialId);
    setMethod('upi');
  }, [initialId]);
  useEffect(() => {
    if (invoice) setAmount(paiseToRupees(invoice.remaining));
  }, [invoice]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!invoice) return;
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const paise = rupeesToPaise(amount);
    if (!paise) return toast.error('Enter the amount you paid, in rupees');
    setBusy(true);
    try {
      await request(`/invoices/${invoice.id}/claims`, {
        body: { amount: paise, method, reference: v.reference || undefined, paidOn: v.paidOn },
      });
      toast.success('Sent. Your teacher will confirm it');
      onDone();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={initialId !== null} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90vh] max-w-lg overflow-y-auto rounded-t-2xl"
      >
        <SheetHeader>
          <SheetTitle>Tell your teacher you paid</SheetTitle>
          <SheetDescription>
            They will check and confirm it. You can withdraw the request until then.
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="mt-4 space-y-4">
          {invoices.length > 1 && (
            <div className="space-y-1.5">
              <Label>Which fee?</Label>
              <PickMenu
                label="Which fee"
                placeholder="Choose a fee"
                value={id}
                options={invoices.map((i) => ({
                  value: i.id,
                  label: `${label(i)} · ${formatMoney(i.remaining)}`,
                }))}
                onPick={setId}
              />
            </div>
          )}
          {invoice && invoices.length === 1 && (
            <p className="text-sm text-muted-foreground">
              {label(invoice)} · {formatMoney(invoice.remaining)} left
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="pamt">Amount you paid (₹)</Label>
            <Input
              id="pamt"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">
              Paying extra? It is kept for your next fees.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>How did you pay?</Label>
            <div role="group" aria-label="How did you pay" className="flex gap-2">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={method === m}
                  onClick={() => setMethod(m)}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-xs font-medium',
                    method === m
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  {METHOD_LABEL[m]}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="pdate">Date paid</Label>
              <Input
                id="pdate"
                name="paidOn"
                type="date"
                required
                defaultValue={dateKey(timeZone)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pref">Reference</Label>
              <Input id="pref" name="reference" placeholder="Optional" />
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={busy || !invoice}>
            {busy ? 'Sending…' : 'Send to my teacher'}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

export function StudentFees() {
  const { slug } = useParams<{ slug: string }>();
  const { request } = useAuth();
  const [data, setData] = useState<{ invoices: Invoice[]; summary: Summary } | null>(null);
  const [paying, setPaying] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await request('/me/invoices'));
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);

  async function withdraw(claimId: string) {
    try {
      await request(`/claims/${claimId}/withdraw`, { body: {} });
      toast.success('Your payment request was withdrawn');
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  const invoices = data?.invoices ?? [];
  const open = invoices.filter((i) =>
    ['due', 'partially_paid', 'pending_approval'].includes(i.status),
  );
  const canPay = invoices.filter(payable).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const next = [...open].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const owed = data?.summary.outstanding ?? 0;
  const overdue = (data?.summary.overdue ?? 0) > 0;

  return (
    <div className="space-y-5">
      <h1 className="text-3xl">Fees</h1>

      {data === null ? (
        <Skeleton className="h-36 w-full rounded-2xl" />
      ) : (
        <Card className="flex flex-col gap-4 bg-lavender p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-bold">You owe</div>
            <div className="text-3xl font-extrabold">{formatMoney(owed)}</div>
            <div className={cn('text-xs', overdue ? 'text-destructive' : 'text-muted-foreground')}>
              {owed === 0
                ? 'Nothing to pay right now'
                : overdue
                  ? `${formatMoney(data.summary.overdue)} is overdue`
                  : next
                    ? `Next due ${formatDate(next.dueDate)} · ${next.batch.name}`
                    : ''}
            </div>
            {data.summary.credit > 0 && (
              <div className="mt-1 text-xs text-success">
                Advance credit {formatMoney(data.summary.credit)}
              </div>
            )}
          </div>
          {canPay.length > 0 && (
            <Button size="lg" className="w-full sm:w-auto" onClick={() => setPaying(canPay[0]!.id)}>
              I paid
            </Button>
          )}
          {open.length > 0 && canPay.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Your payment is waiting for your teacher to confirm.
            </p>
          )}
        </Card>
      )}

      <section aria-labelledby="hist" className="space-y-2">
        <h2 id="hist" className="text-xl">
          History
        </h2>
        {data === null ? (
          <Skeleton className="h-32 w-full rounded-xl" />
        ) : invoices.length === 0 ? (
          <Card className="p-6 text-center text-sm text-muted-foreground">
            No fees yet. They appear once you are in a batch.
          </Card>
        ) : (
          <ul className="clay-card divide-y">
            {invoices.map((i) => {
              const chip = chipFor(i);
              const receipt = i.payments[0];
              return (
                <li key={i.id} className="space-y-1 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold">{label(i)}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatMoney(i.amountDue)}
                        {i.paid > 0 && i.status !== 'paid'
                          ? ` · ${formatMoney(i.remaining)} left`
                          : ''}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
                        chip.cls,
                      )}
                    >
                      {chip.text}
                    </span>
                  </div>
                  {i.pendingClaim && (
                    <p className="text-xs text-muted-foreground">
                      Waiting for your teacher to confirm{' '}
                      {formatMoney(i.pendingClaim.claimedAmount)} (
                      {METHOD_LABEL[i.pendingClaim.method]}).{' '}
                      <button
                        type="button"
                        className="font-medium text-primary"
                        onClick={() => withdraw(i.pendingClaim!.id)}
                      >
                        Withdraw
                      </button>
                    </p>
                  )}
                  {i.lastRejection && !i.pendingClaim && (
                    <p className="text-xs text-destructive">
                      Not accepted{i.lastRejection.reason ? `: ${i.lastRejection.reason}` : '.'}
                    </p>
                  )}
                  {payable(i) && canPay.length > 1 && (
                    <button
                      type="button"
                      className="text-xs font-medium text-primary"
                      onClick={() => setPaying(i.id)}
                    >
                      I paid this
                    </button>
                  )}
                  {receipt && (
                    <Link
                      href={`/${slug}/student/receipts/${receipt.id}`}
                      className="block text-xs font-medium text-primary"
                    >
                      Receipt {receipt.receiptNo}
                      {i.payments.length > 1 ? ` (+${i.payments.length - 1})` : ''}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <PaySheet
        invoices={canPay}
        initialId={paying}
        onClose={() => setPaying(null)}
        onDone={() => {
          setPaying(null);
          void load();
        }}
      />
    </div>
  );
}
