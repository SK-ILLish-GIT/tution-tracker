'use client';

import { dateKey, PLATFORM_ZONE } from '@/lib/dates';
import { useState } from 'react';
import { PickMenu } from '@/components/PickMenu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { describeError } from '@/lib/api';
import { paiseToRupees, rupeesToPaise } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

// Records money received on one platform bill. The server keeps the rules (not more than is owed).
export function PaymentForm({
  invoiceId,
  remaining,
  onDone,
  onCancel,
}: {
  invoiceId: string;
  remaining: number;
  onDone(restored: boolean): void;
  onCancel(): void;
}) {
  const request = usePlatformRequest();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('bank');

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const amount = rupeesToPaise(String(f.get('amount') ?? ''));
    if (!amount) return setError('Enter the amount received, in rupees.');
    setBusy(true);
    setError(null);
    try {
      const res = await request<{ workspaceRestored: boolean }>(
        `/platform/invoices/${invoiceId}/payments`,
        {
          body: {
            amount,
            method,
            reference: String(f.get('reference') ?? '') || undefined,
            receivedOn: f.get('receivedOn'),
          },
        },
      );
      onDone(res.workspaceRestored);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-3 grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 md:grid-cols-4"
    >
      <div className="space-y-1.5">
        <Label htmlFor={`amt-${invoiceId}`}>Received (₹)</Label>
        <Input
          id={`amt-${invoiceId}`}
          name="amount"
          type="number"
          min="0.01"
          step="0.01"
          required
          defaultValue={paiseToRupees(remaining)}
        />
      </div>
      <div className="space-y-1.5">
        <Label>Method</Label>
        <PickMenu
          label="Method"
          className="h-10"
          placeholder="Bank transfer"
          value={method}
          options={[
            { value: 'bank', label: 'Bank transfer' },
            { value: 'upi', label: 'UPI' },
            { value: 'cash', label: 'Cash' },
            { value: 'other', label: 'Other' },
          ]}
          onPick={setMethod}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`on-${invoiceId}`}>Date</Label>
        <Input
          id={`on-${invoiceId}`}
          name="receivedOn"
          type="date"
          defaultValue={dateKey(PLATFORM_ZONE)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`ref-${invoiceId}`}>Reference</Label>
        <Input id={`ref-${invoiceId}`} name="reference" placeholder="Optional" />
      </div>
      {error && (
        <p role="alert" className="col-span-full text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="col-span-full flex gap-2">
        <Button size="sm" disabled={busy}>
          {busy ? 'Saving…' : 'Record payment'}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
