'use client';

import { ArrowLeft, Check, MessageCircle, Printer } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatMoney, METHOD_LABEL } from '@/lib/format';

interface Receipt {
  receiptNo: string;
  amount: number;
  method: string;
  reference: string | null;
  receivedOn: string;
  for: string;
  student: { fullName: string; email: string };
  batchName: string;
  institute: { name: string; phone: string | null };
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

// A receipt for one payment, printable. The shell's navigation is hidden when printing.
export default function ReceiptPage() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const { request } = useAuth();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    request<Receipt>(`/payments/${id}/receipt`)
      .then(setReceipt)
      .catch((err) => setError(describeError(err)));
  }, [request, id]);

  const share = receipt
    ? `https://wa.me/?text=${encodeURIComponent(
        `${receipt.institute.name}: received ${formatMoney(receipt.amount)} from ${receipt.student.fullName} for ${receipt.for} on ${formatDate(receipt.receivedOn)}. Receipt ${receipt.receiptNo}.`,
      )}`
    : '';

  return (
    <div className="mx-auto max-w-sm space-y-3">
      <Link
        href={`/${slug}/student/fees`}
        className="no-print inline-flex items-center gap-1 text-sm text-muted-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Fees
      </Link>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!receipt && !error && <Skeleton className="h-96 w-full rounded-xl" />}

      {receipt && (
        <>
          <Card className="overflow-hidden" aria-label={`Receipt ${receipt.receiptNo}`}>
            <div className="p-5 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Check className="h-6 w-6" aria-hidden />
              </div>
              <p className="mt-2 text-sm text-muted-foreground">Payment received</p>
              <h1 className="mt-1 text-3xl font-semibold">{formatMoney(receipt.amount)}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Paid on {formatDate(receipt.receivedOn)} by{' '}
                {METHOD_LABEL[receipt.method] ?? receipt.method}
              </p>
            </div>

            <div className="border-t border-dashed" />

            <div className="space-y-4 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-sm font-medium">
                  {initials(receipt.institute.name)}
                </div>
                <div>
                  <div className="font-medium">{receipt.institute.name}</div>
                  {receipt.institute.phone && (
                    <div className="text-xs text-muted-foreground">{receipt.institute.phone}</div>
                  )}
                </div>
              </div>

              <dl className="space-y-2 text-sm">
                {(
                  [
                    ['Received from', receipt.student.fullName],
                    ['Batch', receipt.batchName],
                    ['For', receipt.for],
                    ...(receipt.reference ? [['Reference', receipt.reference]] : []),
                  ] as [string, string][]
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-right">{v}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Receipt no.</dt>
                  <dd className="font-mono text-[13px]">{receipt.receiptNo}</dd>
                </div>
              </dl>
            </div>
          </Card>

          <div className="no-print flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden /> Print or save PDF
            </Button>
            <Button asChild variant="secondary" className="flex-1">
              <a href={share} target="_blank" rel="noreferrer">
                <MessageCircle className="h-4 w-4" aria-hidden /> Share
              </a>
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
