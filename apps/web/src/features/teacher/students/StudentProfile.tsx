'use client';

import { dateKey } from '@/lib/dates';
import { ArrowLeft, MessageCircle, Phone } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney, invoiceTitle } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Profile {
  student: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    guardianName: string | null;
    guardianPhone: string | null;
    status: string;
  };
  enrollments: {
    id: string;
    batchId: string;
    batchName: string;
    status: string;
    joinedOn: string;
    leftOn: string | null;
    present: number;
    absent: number;
  }[];
  invoices: {
    id: string;
    batchName: string;
    kind: string;
    period: string | null;
    amountDue: number;
    paid: number;
    dueDate: string;
    status: string;
  }[];
}

const digits = (p: string) => p.replace(/\D/g, '');

// One student on one screen: contact, each batch's attendance, and what they owe or have paid.
export function StudentProfile() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const { request, institute, user, timeZone } = useAuth();
  const [p, setP] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Taking a student out of the tuition is the admin's call.
  const canWrite =
    user?.role === 'admin' &&
    institute?.approvalStatus === 'approved' &&
    institute.status === 'active';
  const today = dateKey(timeZone);

  const load = useCallback(async () => {
    try {
      setError(null);
      setP(await request<Profile>(`/students/${id}/profile`));
    } catch (err) {
      const msg = describeError(err);
      setError(msg);
      toast.error(msg);
    }
  }, [request, id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(status: 'active' | 'inactive') {
    if (
      status === 'inactive' &&
      !confirm(
        'Deactivate this student? They leave their batches and can’t sign in. History is kept.',
      )
    )
      return;
    try {
      await request(`/students/${id}/status`, { method: 'PATCH', body: { status } });
      toast.success(status === 'inactive' ? 'Student deactivated' : 'Student reactivated');
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  if (error && !p) {
    return (
      <div className="space-y-4">
        <Link
          href={`/${slug}/teacher/batches`}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Batches
        </Link>
        <Card className="p-5 text-sm text-muted-foreground">{error}</Card>
      </div>
    );
  }
  if (!p) return <Skeleton className="h-64 w-full rounded-xl" />;
  const s = p.student;
  const owed = p.invoices
    .filter((i) => i.status !== 'paid')
    .reduce((n, i) => n + (i.amountDue - i.paid), 0);

  return (
    <div className="space-y-6">
      <Link
        href={`/${slug}/teacher/batches`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Batches
      </Link>

      <header>
        <h1 className="text-2xl font-semibold">
          {s.fullName} {s.status === 'inactive' && <Badge variant="outline">Inactive</Badge>}
        </h1>
        <p className="text-sm text-muted-foreground">{s.email}</p>
      </header>

      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Contact</h2>
        {[
          { label: 'Student', phone: s.phone },
          {
            label: s.guardianName ? `Guardian · ${s.guardianName}` : 'Guardian',
            phone: s.guardianPhone,
          },
        ]
          .filter((c) => c.phone)
          .map((c) => (
            <div key={c.label} className="flex items-center justify-between gap-3 text-sm">
              <div>
                <div className="text-xs text-muted-foreground">{c.label}</div>
                <div>{c.phone}</div>
              </div>
              <div className="flex gap-1">
                <Button asChild variant="secondary" size="icon" aria-label={`Call ${c.label}`}>
                  <a href={`tel:${c.phone}`}>
                    <Phone className="h-4 w-4" />
                  </a>
                </Button>
                <Button asChild variant="secondary" size="icon" aria-label={`WhatsApp ${c.label}`}>
                  <a href={`https://wa.me/${digits(c.phone!)}`} target="_blank" rel="noreferrer">
                    <MessageCircle className="h-4 w-4" />
                  </a>
                </Button>
              </div>
            </div>
          ))}
        {!s.phone && !s.guardianPhone && (
          <p className="text-sm text-muted-foreground">No phone number saved.</p>
        )}
      </Card>

      <section aria-labelledby="att-h" className="space-y-2">
        <h2 id="att-h" className="font-semibold">
          Attendance
        </h2>
        {p.enrollments.length === 0 && (
          <p className="text-sm text-muted-foreground">Not in any batch yet.</p>
        )}
        {p.enrollments.map((e) => {
          const total = e.present + e.absent;
          const pct = total ? Math.round((e.present / total) * 100) : null;
          return (
            <Card key={e.id} className="p-4">
              <div className="flex items-center justify-between">
                <Link
                  href={`/${slug}/teacher/batches/${e.batchId}`}
                  className="font-medium text-foreground"
                >
                  {e.batchName}
                </Link>
                {e.status !== 'active' && <Badge variant="outline">{e.status}</Badge>}
              </div>
              <div className="mt-2 text-sm text-muted-foreground">
                {pct === null
                  ? 'No classes marked yet'
                  : `${pct}% · ${e.present} of ${total} classes`}
              </div>
              {pct !== null && (
                <div className="mt-2 h-1.5 rounded-full bg-muted" aria-hidden>
                  <div
                    className={cn('h-1.5 rounded-full', pct < 50 ? 'bg-destructive' : 'bg-primary')}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </Card>
          );
        })}
      </section>

      <section aria-labelledby="fee-h" className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 id="fee-h" className="font-semibold">
            Fees
          </h2>
          <span className={cn('text-sm', owed > 0 ? 'text-destructive' : 'text-muted-foreground')}>
            {owed > 0 ? `${formatMoney(owed)} to pay` : 'All paid'}
          </span>
        </div>
        <ul className="space-y-2">
          {p.invoices.map((i) => {
            const overdue = i.status !== 'paid' && i.dueDate < today;
            return (
              <li
                key={i.id}
                className="flex items-center justify-between rounded-xl border bg-card px-3 py-3 text-sm"
              >
                <div>
                  <div className="font-medium">{invoiceTitle(i.kind, i.period)}</div>
                  <div className="text-xs text-muted-foreground">{i.batchName}</div>
                </div>
                <div className="text-right">
                  <div>{formatMoney(i.amountDue)}</div>
                  <Badge
                    variant={
                      overdue ? 'destructive' : i.status === 'paid' ? 'secondary' : 'outline'
                    }
                  >
                    {i.status === 'paid'
                      ? 'Paid'
                      : overdue
                        ? 'Overdue'
                        : i.status === 'partially_paid'
                          ? `Part paid · ${formatMoney(i.paid)}`
                          : i.status === 'pending_approval'
                            ? 'Waiting for you'
                            : 'Due'}
                  </Badge>
                </div>
              </li>
            );
          })}
        </ul>
        {p.invoices.length === 0 && (
          <p className="text-sm text-muted-foreground">No invoices yet.</p>
        )}
      </section>

      {canWrite && (
        <div>
          {s.status === 'active' ? (
            <Button variant="outline" onClick={() => setStatus('inactive')}>
              Deactivate student
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setStatus('active')}>
              Reactivate student
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
