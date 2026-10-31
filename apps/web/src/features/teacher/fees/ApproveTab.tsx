'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

export interface Claim {
  id: string;
  claimedAmount: number;
  method: string;
  reference: string | null;
  note: string | null;
  paidOn: string;
  student: { id: string; fullName: string };
  batchName: string;
  invoice: { kind: string; period: string | null; amountDue: number; remaining: number };
}

function ClaimCard({
  claim,
  canWrite,
  onChanged,
}: {
  claim: Claim;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const { request } = useAuth();
  const [amount, setAmount] = useState(paiseToRupees(claim.claimedAmount));
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function decide(kind: 'accept' | 'reject') {
    setBusy(true);
    try {
      if (kind === 'accept') {
        const paise = rupeesToPaise(amount);
        if (!paise) return toast.error('Enter the amount you received');
        await request(`/claims/${claim.id}/accept`, { body: { amount: paise } });
        toast.success(`Payment from ${claim.student.fullName} accepted`);
      } else {
        if (!reason.trim()) return toast.error('Write a reason. The student will see it');
        await request(`/claims/${claim.id}/reject`, { body: { reason: reason.trim() } });
        toast.success('Request rejected');
      }
      onChanged();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div>
        <div className="font-medium">{claim.student.fullName}</div>
        <div className="text-xs text-muted-foreground">
          {claim.batchName} · {invoiceTitle(claim.invoice.kind, claim.invoice.period)}
        </div>
      </div>
      <div className="text-sm">
        Says they paid <b className="font-semibold">{formatMoney(claim.claimedAmount)}</b> by{' '}
        {METHOD_LABEL[claim.method]}
        <div className="text-xs text-muted-foreground">
          {formatDate(claim.paidOn)}
          {claim.reference ? ` · ref ${claim.reference}` : ''} ·{' '}
          {formatMoney(claim.invoice.remaining)} still due
        </div>
        {claim.note && (
          <div className="mt-1 text-xs italic text-muted-foreground">“{claim.note}”</div>
        )}
      </div>
      {canWrite &&
        (rejecting ? (
          <div className="space-y-2">
            <Label htmlFor={`r-${claim.id}`}>Reason (the student will see this)</Label>
            <Input
              id={`r-${claim.id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setRejecting(false)}>
                Back
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                disabled={busy}
                onClick={() => decide('reject')}
              >
                Reject request
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Label htmlFor={`a-${claim.id}`} className="shrink-0 text-xs text-muted-foreground">
                You received ₹
              </Label>
              <Input
                id={`a-${claim.id}`}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button className="flex-[1.4]" disabled={busy} onClick={() => decide('accept')}>
                Accept
              </Button>
              <Button variant="outline" className="flex-1" onClick={() => setRejecting(true)}>
                Reject
              </Button>
            </div>
          </div>
        ))}
    </Card>
  );
}

export function ApproveTab({
  claims,
  canWrite,
  onChanged,
}: {
  claims: Claim[];
  canWrite: boolean;
  onChanged: () => void;
}) {
  if (claims.length === 0)
    return (
      <Card className="p-6 text-center text-sm text-muted-foreground">No payments waiting 🎉</Card>
    );
  return (
    <ul className="space-y-3">
      {claims.map((c) => (
        <li key={c.id}>
          <ClaimCard claim={c} canWrite={canWrite} onChanged={onChanged} />
        </li>
      ))}
    </ul>
  );
}
