import { PLATFORM_ZONE } from '@/lib/dates';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatMoney, monthLabel } from '@/lib/format';

export type Tone = 'ok' | 'warn' | 'bad' | 'muted';

const TONES: Record<Tone, string> = {
  ok: 'bg-success/15 text-success',
  warn: 'bg-warning/15 text-warning',
  bad: 'bg-destructive/15 text-destructive',
  muted: 'bg-muted text-muted-foreground',
};

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: 'bad';
}) {
  return (
    <Card className={cn('p-3 md:p-4', tone === 'bad' && 'border-destructive/40 bg-destructive/10')}>
      <div className={cn('text-xs text-muted-foreground', tone === 'bad' && 'text-destructive')}>
        {label}
      </div>
      <div
        className={cn(
          'mt-1 text-lg font-semibold md:text-xl',
          tone === 'bad' && 'text-destructive',
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </Card>
  );
}

export interface TuitionRow {
  id: string;
  name: string;
  slug: string;
  subject: string | null;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  status: 'active' | 'suspended';
  suspendedReason: 'manual' | 'overdue' | null;
  createdAt: string;
  feesHandledBy: 'admin' | 'teacher';
  students: number;
  teachers: number;
  batches: number;
  activeStudents: number;
  customPrice: number | null;
  monthlyPrice: number | null;
  ownerName: string | null;
  ownerEmail: string | null;
  owes: number;
  overdueDays: number | null;
  needsPrice: boolean;
  planName: string | null;
  overLimit: boolean;
  slab: {
    name: string;
    label: string;
    plan: string;
    maxTeachers: number | null;
    minStudents: number;
    maxStudents: number | null;
  } | null;
}

/** The one thing to say about a tuition, most urgent first. */
export function statusOf(r: TuitionRow): { tone: Tone; label: string } {
  if (r.approvalStatus === 'pending') return { tone: 'warn', label: 'Pending' };
  if (r.approvalStatus === 'rejected') return { tone: 'muted', label: 'Rejected' };
  if (r.status === 'suspended') {
    return {
      tone: 'bad',
      label: r.suspendedReason === 'overdue' ? 'Read-only, unpaid' : 'Suspended',
    };
  }
  if (r.overdueDays) return { tone: 'bad', label: `Overdue ${r.overdueDays}d` };
  if (r.overLimit) return { tone: 'warn', label: 'Over its plan' };
  if (r.needsPrice) return { tone: 'warn', label: 'Needs a price' };
  return { tone: 'ok', label: 'Active' };
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Solo Pro · up to 50 students", or "Custom" for a tuition that fits no plan. */
export const slabText = (s: TuitionRow['slab']) =>
  s
    ? `${s.plan} · ${s.maxStudents === null ? 'any number of students' : `up to ${s.maxStudents} students`}`
    : 'Custom';

export function when(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: PLATFORM_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export interface ActivityRow {
  id: string;
  createdAt: string;
  action: string;
  after: Record<string, unknown> | null;
  by: string | null;
  instituteName?: string;
}

/** One line for what happened. */
export function describeActivity(a: ActivityRow): string {
  const x = a.after ?? {};
  switch (a.action) {
    case 'platform.approve':
      return 'Approved';
    case 'platform.reject':
      return 'Rejected';
    case 'platform.suspend':
      return 'Suspended';
    case 'platform.reactivate':
      return 'Reactivated';
    case 'platform.fees_handler':
      return `Fees now handled by ${x.handledBy === 'teacher' ? 'teachers' : 'the admin'}`;
    case 'platform.plan':
      return x.planName
        ? `Plan set to ${String(x.planName)}${x.chosenBy ? ' by the tuition' : ''}`
        : 'Plan choice cleared';
    case 'platform.price':
      return typeof x.customPriceOverride === 'number'
        ? `Custom price set to ${formatMoney(x.customPriceOverride)} a month`
        : 'Custom price removed';
    case 'platform.payment':
      return `Recorded ${formatMoney(Number(x.amount ?? 0))}${
        typeof x.period === 'string' ? ` for ${monthLabel(x.period)}` : ''
      }`;
    case 'platform.void':
      return `Cancelled the bill${typeof x.period === 'string' ? ` for ${monthLabel(x.period)}` : ''}${
        typeof x.reason === 'string' ? `: ${x.reason}` : ''
      }`;
    default:
      return a.action.replace('platform.', '');
  }
}
