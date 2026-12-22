'use client';

import { CalendarDays, Check, Mail } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { APP_NAME, BOOKING_URL, SUPPORT_EMAIL } from '@/lib/config';
import { formatDate, formatMoney, monthLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Plan {
  plan: string;
  family: string;
  label: string;
  maxTeachers: number | null;
  maxStudents: number | null;
  monthlyPrice: number | null;
  fits: boolean;
}

interface Billing {
  billingStartsOn: string;
  chosenPlan: string | null;
  usage: { students: number; teachers: number };
  plans: Plan[];
  thisMonth: {
    activeStudents: number;
    teachers: number;
    slab: { plan: string } | null;
    estimatedAmount: number | null;
    customPrice: number | null;
    billed: boolean;
  };
  invoices: {
    period: string;
    activeStudents: number;
    amount: number;
    status: 'due' | 'paid' | 'void';
    dueDate: string;
    overdue: boolean;
  }[];
  readOnly: { reason: 'manual' | 'overdue' } | null;
}

const teachersText = (n: number | null) =>
  n === null ? 'Any number of teachers' : `${n} teacher${n === 1 ? '' : 's'}`;
const studentsText = (n: number | null) =>
  n === null ? 'Any number of students' : `Up to ${n} students`;

function Meter({ label, used, max }: { label: string; used: number; max: number | null }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span>
          {used}
          {max !== null ? ` of ${max}` : ''}
        </span>
      </div>
      {max !== null && (
        <div className="mt-1 h-1.5 rounded-full bg-muted" aria-hidden>
          <div
            className={cn('h-1.5 rounded-full', pct >= 90 ? 'bg-warning' : 'bg-primary')}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

// What the tuition pays the platform: the plan it is on, the plans it can move to, and its invoices.
export default function BillingPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request, user } = useAuth();
  const [data, setData] = useState<Billing | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await request<Billing>('/institute/billing'));
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    if (user && user.role !== 'admin') {
      router.replace(`/${slug}/teacher`);
      return;
    }
    void load();
  }, [user, router, slug, load]);

  async function choose(p: Plan) {
    const price = p.monthlyPrice === null ? '' : ` (${formatMoney(p.monthlyPrice)} a month)`;
    if (!confirm(`Switch to ${p.plan}${price}? It applies from your next bill.`)) return;
    setBusy(p.plan);
    try {
      await request('/institute/billing/plan', { body: { planName: p.plan } });
      toast.success(`You are on ${p.plan}`);
      await load();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  const current = data?.plans.find((p) => p.plan === data.chosenPlan);
  const families = [...new Set(data?.plans.map((p) => p.family) ?? [])];

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Billing</h1>

      {data?.readOnly && (
        <p
          role="status"
          className="rounded-md bg-[var(--warn-bg)] px-4 py-3 text-sm text-[var(--warn)]"
        >
          {data.readOnly.reason === 'overdue'
            ? 'Your tuition is read-only because a platform invoice is more than 30 days overdue. Once it is paid, you can make changes again.'
            : `Your tuition was made read-only by the ${APP_NAME} team. Please contact us.`}
        </p>
      )}

      {data === null ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <>
          <Card className="space-y-4 p-4">
            <div>
              <div className="text-xs text-muted-foreground">Your plan</div>
              <div className="text-xl font-semibold">
                {data.chosenPlan ?? data.thisMonth.slab?.plan ?? 'Not chosen yet'}
              </div>
              <p className="text-sm text-muted-foreground">
                {data.chosenPlan
                  ? current?.monthlyPrice != null
                    ? `${formatMoney(current.monthlyPrice)} a month`
                    : ''
                  : 'Choose a plan below. Until you do, you are billed on the cheapest plan that fits.'}
                {data.thisMonth.customPrice !== null &&
                  ` Your agreed price is ${formatMoney(data.thisMonth.customPrice)} a month.`}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Meter
                label="Students"
                used={data.usage.students}
                max={current?.maxStudents ?? null}
              />
              <Meter
                label="Teachers"
                used={data.usage.teachers}
                max={current?.maxTeachers ?? null}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {data.thisMonth.billed ? (
                data.thisMonth.estimatedAmount === null ? (
                  'Your tuition is bigger than our standard plans, so we will agree a price with you.'
                ) : (
                  <>
                    If this month ended now you would be billed{' '}
                    {formatMoney(data.thisMonth.estimatedAmount)}.
                  </>
                )
              ) : (
                <>Your first month is free. Billing starts on {formatDate(data.billingStartsOn)}.</>
              )}{' '}
              You are billed after each month ends.
            </p>
          </Card>

          <section aria-labelledby="plans-h" className="space-y-3">
            <h2 id="plans-h" className="font-medium">
              Choose a plan
            </h2>
            {families.map((family) => (
              <div key={family} className="space-y-2">
                <div className="text-sm text-muted-foreground">{family}</div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {data.plans
                    .filter((p) => p.family === family)
                    .map((p) => {
                      const mine = p.plan === data.chosenPlan;
                      return (
                        <Card
                          key={p.plan}
                          className={cn('flex flex-col p-4', mine && 'border-2 border-primary')}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-medium">{p.plan}</span>
                            {mine && (
                              <Check className="h-4 w-4 text-primary" aria-label="Your plan" />
                            )}
                          </div>
                          <div className="mt-1 text-xl font-semibold">
                            {p.monthlyPrice === null ? '—' : formatMoney(p.monthlyPrice)}
                            <span className="text-xs font-normal text-muted-foreground">
                              {' '}
                              a month
                            </span>
                          </div>
                          <div className="mt-1 flex-1 text-sm text-muted-foreground">
                            {studentsText(p.maxStudents)}
                            <br />
                            {teachersText(p.maxTeachers)}
                          </div>
                          <Button
                            className="mt-3"
                            size="sm"
                            variant={mine ? 'secondary' : 'outline'}
                            disabled={mine || !p.fits || busy !== null}
                            onClick={() => void choose(p)}
                          >
                            {mine
                              ? 'Your plan'
                              : !p.fits
                                ? 'Too small for you'
                                : busy === p.plan
                                  ? 'Saving…'
                                  : 'Choose'}
                          </Button>
                        </Card>
                      );
                    })}
                </div>
              </div>
            ))}

            <Card className="p-4">
              <div className="font-medium">Custom</div>
              <p className="text-sm text-muted-foreground">
                Bigger than our largest plan, or something special in mind? Talk to us and we will
                set a plan and price that suits you.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" asChild>
                  <a href={BOOKING_URL} target="_blank" rel="noreferrer">
                    <CalendarDays className="h-4 w-4" /> Book a 15 minute call
                  </a>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <a
                    href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`${APP_NAME} custom plan`)}`}
                  >
                    <Mail className="h-4 w-4" /> Email {SUPPORT_EMAIL}
                  </a>
                </Button>
              </div>
            </Card>
          </section>

          <section aria-labelledby="inv-h" className="space-y-2">
            <h2 id="inv-h" className="font-medium">
              Invoices
            </h2>
            {data.invoices.length === 0 ? (
              <p className="text-sm text-muted-foreground">No invoices yet.</p>
            ) : (
              <Card className="divide-y">
                {data.invoices.map((inv) => (
                  <div key={inv.period} className="flex items-start justify-between gap-3 p-4">
                    <div>
                      <div className="font-medium">
                        {monthLabel(inv.period)}{' '}
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-xs font-medium',
                            inv.status === 'paid'
                              ? 'bg-success/15 text-success'
                              : inv.status === 'void'
                                ? 'bg-muted text-muted-foreground'
                                : inv.overdue
                                  ? 'bg-destructive/15 text-destructive'
                                  : 'bg-warning/15 text-warning',
                          )}
                        >
                          {inv.status === 'paid'
                            ? 'Paid'
                            : inv.status === 'void'
                              ? 'Cancelled'
                              : inv.overdue
                                ? 'Overdue'
                                : 'Due'}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {inv.activeStudents} student{inv.activeStudents === 1 ? '' : 's'} · due{' '}
                        {formatDate(inv.dueDate)}
                      </div>
                    </div>
                    <div className="font-medium">{formatMoney(inv.amount)}</div>
                  </div>
                ))}
              </Card>
            )}
            <p className="text-xs text-muted-foreground">
              To pay an invoice, pay the {APP_NAME} team directly. They record the payment and the
              invoice shows as Paid.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
