'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BillItem } from '@/components/platform/BillItem';
import { PaymentForm } from '@/components/platform/PaymentForm';
import { PickMenu } from '@/components/PickMenu';
import { count, Pill } from '@/components/platform/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { formatDate, monthLabel } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

interface Invoice {
  id: string;
  institute: { id: string; name: string; slug: string };
  period: string;
  activeStudents: number;
  slab: { name: string; maxStudents: number | null } | null;
  amount: number;
  paid: number;
  remaining: number;
  status: 'due' | 'paid' | 'void';
  dueDate: string;
  overdue: boolean;
}

const PAGE_SIZE = 20;

// Every bill the platform has sent, newest month first.
export function InvoicesTab({ refreshKey, onChanged }: { refreshKey: number; onChanged(): void }) {
  const request = usePlatformRequest();
  const [status, setStatus] = useState('due');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ invoices: Invoice[]; total: number } | null>(null);
  const [paying, setPaying] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (status) params.set('status', status);
      setData(await request(`/platform/invoices?${params}`));
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request, status, page]);
  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function voidInvoice(inv: Invoice) {
    const reason = prompt(
      `Cancel ${inv.institute.name}'s bill for ${monthLabel(inv.period)}? Reason:`,
    );
    if (!reason?.trim()) return;
    try {
      await request(`/platform/invoices/${inv.id}/void`, { body: { reason: reason.trim() } });
      toast.success('Bill cancelled');
      onChanged();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        Show
        <PickMenu
          label="Show bills"
          className="h-9 w-40"
          placeholder="Unpaid"
          value={status}
          options={[
            { value: 'due', label: 'Unpaid' },
            { value: 'overdue', label: 'Overdue' },
            { value: 'paid', label: 'Paid' },
            { value: 'void', label: 'Cancelled' },
            { value: '', label: 'All' },
          ]}
          onPick={(v) => {
            setStatus(v);
            setPage(1);
          }}
        />
      </div>

      {data === null ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : data.invoices.length === 0 ? (
        <p className="text-sm text-muted-foreground">No bills here.</p>
      ) : (
        <Card className="divide-y">
          {data.invoices.map((inv) => (
            <BillItem
              key={inv.id}
              heading={
                <>
                  <Link
                    href={`/platform/tuitions/${inv.institute.id}`}
                    className="font-medium hover:underline"
                  >
                    {inv.institute.name}
                  </Link>
                  <span className="text-sm text-muted-foreground">{monthLabel(inv.period)}</span>
                </>
              }
              badge={
                inv.status === 'paid' ? (
                  <Pill tone="ok">Paid</Pill>
                ) : inv.status === 'void' ? (
                  <Pill tone="muted">Cancelled</Pill>
                ) : (
                  <Pill tone={inv.overdue ? 'bad' : 'warn'}>{inv.overdue ? 'Overdue' : 'Due'}</Pill>
                )
              }
              meta={`${count(inv.activeStudents, 'student')}${
                inv.slab ? ` · ${inv.slab.name} plan` : ' · custom price'
              } · due ${formatDate(inv.dueDate)}`}
              amount={inv.amount}
              left={inv.status === 'due' ? inv.remaining : undefined}
              actions={
                inv.status === 'due' ? (
                  <>
                    {inv.paid === 0 && (
                      <Button size="sm" variant="ghost" onClick={() => voidInvoice(inv)}>
                        Cancel bill
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setPaying(paying === inv.id ? null : inv.id)}
                    >
                      Record payment
                    </Button>
                  </>
                ) : undefined
              }
            >
              {paying === inv.id && (
                <PaymentForm
                  invoiceId={inv.id}
                  remaining={inv.remaining}
                  onCancel={() => setPaying(null)}
                  onDone={(restored) => {
                    setPaying(null);
                    toast.success(
                      restored
                        ? `Payment recorded. ${inv.institute.name} can make changes again.`
                        : 'Payment recorded',
                    );
                    onChanged();
                  }}
                />
              )}
            </BillItem>
          ))}
        </Card>
      )}

      {data && pages > 1 && (
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
