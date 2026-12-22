'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BillItem } from '@/components/platform/BillItem';
import { PickMenu } from '@/components/PickMenu';
import { PaymentForm } from '@/components/platform/PaymentForm';
import {
  describeActivity,
  count,
  Pill,
  slabText,
  Stat,
  statusOf,
  when,
  type ActivityRow,
  type TuitionRow,
} from '@/components/platform/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError, describeError } from '@/lib/api';
import { formatDate, formatMoney, monthLabel, paiseToRupees, rupeesToPaise } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

interface Detail {
  institute: TuitionRow & { contactPhone: string | null; ownerPhone: string | null };
  invoices: {
    id: string;
    period: string;
    students: number;
    amount: number;
    paid: number;
    status: 'due' | 'paid' | 'void';
    dueDate: string;
    overdue: boolean;
  }[];
  activity: ActivityRow[];
}

type Action = 'approve' | 'reject' | 'suspend' | 'reactivate';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t p-4 first:border-t-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm">{children}</span>
    </div>
  );
}

// One tuition: who owns it, how big it is, what it pays, and the controls over it.
export default function TuitionDetail() {
  const { id } = useParams<{ id: string }>();
  const request = usePlatformRequest();
  const [data, setData] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const [price, setPrice] = useState('');
  const [planNames, setPlanNames] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      const d = await request<Detail>(`/platform/institutes/${id}`);
      setData(d);
      setPrice(paiseToRupees(d.institute.customPrice));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setMissing(true);
      else toast.error(describeError(err));
    }
  }, [request, id]);
  useEffect(() => {
    void load();
    request<{ slabs: { name: string; label: string }[] }>('/platform/slabs')
      .then((r) => setPlanNames(r.slabs.map((s) => `${s.name} ${s.label}`.trim())))
      .catch(() => undefined);
  }, [load, request]);

  async function act(action: Action) {
    if (
      action === 'suspend' &&
      !confirm('Make this tuition read-only? Its people can look but not change anything.')
    )
      return;
    try {
      await request(`/platform/institutes/${id}/${action}`, { method: 'POST', body: {} });
      toast.success(
        {
          approve: 'Approved',
          reject: 'Rejected',
          suspend: 'Suspended',
          reactivate: 'Reactivated',
        }[action],
      );
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  async function setHandler(handledBy: 'admin' | 'teacher') {
    try {
      await request(`/platform/institutes/${id}/fees-handler`, {
        method: 'POST',
        body: { handledBy },
      });
      toast.success('Saved');
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  async function setPlan(planName: string | null) {
    try {
      await request(`/platform/institutes/${id}/subscription`, {
        method: 'PATCH',
        body: { planName },
      });
      toast.success(
        planName ? `Plan set to ${planName}` : 'The bill will pick the cheapest plan that fits',
      );
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  async function savePrice(e: React.FormEvent) {
    e.preventDefault();
    const value = price.trim() === '' ? null : rupeesToPaise(price);
    if (value === undefined) return toast.error('Enter the price in rupees.');
    try {
      await request(`/platform/institutes/${id}/subscription`, {
        method: 'PATCH',
        body: { customPriceOverride: value },
      });
      toast.success(value === null ? 'Back to the plan price' : 'Custom price saved');
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  async function voidInvoice(invoiceId: string, period: string) {
    const reason = prompt(`Cancel the bill for ${monthLabel(period)}? Reason:`);
    if (!reason?.trim()) return;
    try {
      await request(`/platform/invoices/${invoiceId}/void`, { body: { reason: reason.trim() } });
      toast.success('Bill cancelled');
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  const back = (
    <Link
      href="/platform/tuitions"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" /> Tuitions
    </Link>
  );

  if (missing) {
    return (
      <div className="space-y-3">
        {back}
        <p>That tuition doesn’t exist.</p>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-3">
        {back}
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  const t = data.institute;
  const s = statusOf(t);
  const priceSource =
    t.customPrice !== null
      ? 'Custom price'
      : t.planName && t.slab
        ? `${slabText(t.slab)}${t.overLimit ? ' · over its limit' : ''}`
        : t.slab
          ? slabText(t.slab)
          : t.activeStudents === 0
            ? 'No students yet'
            : 'Custom: set a price';

  return (
    <div className="space-y-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{t.name}</h1>
            <Pill tone={s.tone}>{s.label}</Pill>
          </div>
          <div className="text-sm text-muted-foreground">
            /{t.slug} · {t.ownerName ?? 'No owner'}
            {t.ownerEmail ? ` · ${t.ownerEmail}` : ''}
            {t.ownerPhone ? ` · ${t.ownerPhone}` : ''}
          </div>
        </div>
        <div className="flex w-full gap-2 md:w-auto [&>button]:flex-1 md:[&>button]:flex-none">
          {t.approvalStatus === 'pending' && (
            <>
              <Button onClick={() => act('approve')}>Approve</Button>
              <Button variant="outline" onClick={() => act('reject')}>
                Reject
              </Button>
            </>
          )}
          {t.approvalStatus === 'approved' &&
            (t.status === 'active' ? (
              <Button variant="outline" onClick={() => act('suspend')}>
                Suspend
              </Button>
            ) : (
              <Button variant="outline" onClick={() => act('reactivate')}>
                Reactivate
              </Button>
            ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Students now" value={t.activeStudents} sub={`${t.students} ever`} />
        <Stat label="Teachers" value={t.teachers} sub={count(t.batches, 'batch', 'batches')} />
        <Stat
          label="Price a month"
          value={t.monthlyPrice === null ? '—' : formatMoney(t.monthlyPrice)}
          sub={priceSource}
        />
        <Stat
          label="Owes you"
          value={formatMoney(t.owes)}
          sub={t.overdueDays ? `Overdue ${t.overdueDays} days` : undefined}
          tone={t.overdueDays ? 'bad' : undefined}
        />
      </div>

      <Tabs defaultValue="bills">
        <TabsList className="grid h-auto w-full grid-cols-3">
          <TabsTrigger value="bills">Bills</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="bills" className="mt-3">
          {data.invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No bills yet. The first month after signing up is free, and bills go out on the 1st.
            </p>
          ) : (
            <Card className="divide-y">
              {data.invoices.map((inv) => (
                <BillItem
                  key={inv.id}
                  heading={<span className="font-medium">{monthLabel(inv.period)}</span>}
                  badge={
                    inv.status === 'paid' ? (
                      <Pill tone="ok">Paid</Pill>
                    ) : inv.status === 'void' ? (
                      <Pill tone="muted">Cancelled</Pill>
                    ) : (
                      <Pill tone={inv.overdue ? 'bad' : 'warn'}>
                        {inv.overdue ? 'Overdue' : 'Due'}
                      </Pill>
                    )
                  }
                  meta={`${count(inv.students, 'student')} · due ${formatDate(inv.dueDate)}`}
                  amount={inv.amount}
                  left={inv.status === 'due' ? inv.amount - inv.paid : undefined}
                  actions={
                    inv.status === 'due' ? (
                      <>
                        {inv.paid === 0 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => voidInvoice(inv.id, inv.period)}
                          >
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
                      remaining={inv.amount - inv.paid}
                      onCancel={() => setPaying(null)}
                      onDone={(restored) => {
                        setPaying(null);
                        toast.success(
                          restored
                            ? 'Payment recorded. This tuition can make changes again.'
                            : 'Payment recorded',
                        );
                        void load();
                      }}
                    />
                  )}
                </BillItem>
              ))}
            </Card>
          )}
        </TabsContent>

        <TabsContent value="settings" className="mt-3 space-y-4">
          <Card>
            <Row label="Fees handled by">
              <PickMenu
                label="Fees handled by"
                className="h-9 w-36"
                placeholder="Admin"
                value={t.feesHandledBy}
                options={[
                  { value: 'admin', label: 'Admin' },
                  { value: 'teacher', label: 'Teachers' },
                ]}
                onPick={(v) => void setHandler(v as 'admin' | 'teacher')}
              />
            </Row>
            <Row label="Plan">
              <PickMenu
                label="Plan"
                className="h-9 w-44"
                placeholder="Automatic"
                value={t.planName ?? ''}
                options={[
                  { value: '', label: 'Automatic' },
                  ...planNames.map((n) => ({ value: n, label: n })),
                ]}
                onPick={(v) => void setPlan(v || null)}
              />
            </Row>
            <Row label="Joined">{when(t.createdAt)}</Row>
            <Row label="Subject">{t.subject ?? '—'}</Row>
            <Row label="Contact phone">{t.contactPhone ?? '—'}</Row>
          </Card>
          <Card className="p-4">
            <form onSubmit={savePrice} className="space-y-3">
              <div>
                <Label htmlFor="price" className="font-medium">
                  Custom price
                </Label>
                <p className="text-sm text-muted-foreground">
                  A negotiated price a month, in rupees. Leave it empty to charge the plan price
                  {t.slab ? ` (${slabText(t.slab)})` : ''}.
                </p>
              </div>
              <div className="flex gap-2">
                <Input
                  id="price"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Use the plan price"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="max-w-56"
                />
                <Button variant="secondary">Save price</Button>
              </div>
            </form>
          </Card>
        </TabsContent>

        <TabsContent value="activity" className="mt-3">
          {data.activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <Card className="divide-y">
              {data.activity.map((a) => (
                <div key={a.id} className="p-4 text-sm">
                  <div>{describeActivity(a)}</div>
                  <div className="text-xs text-muted-foreground">
                    {when(a.createdAt)}
                    {a.by ? ` · ${a.by}` : ''}
                  </div>
                </div>
              ))}
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
