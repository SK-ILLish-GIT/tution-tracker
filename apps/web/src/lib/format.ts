export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

/** Money travels as integer paise; people type and read rupees. */
export function formatMoney(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
  }).format(paise / 100);
}

export function rupeesToPaise(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : undefined;
}

export function paiseToRupees(paise: number | null | undefined): string {
  return paise == null ? '' : String(paise / 100);
}

export interface ScheduleRule {
  weekday: number;
  startTime: string;
  durationMin: number;
}

export function describeSchedule(rules: ScheduleRule[]): string {
  if (rules.length === 0) return 'No schedule yet';
  return rules
    .map((r) => `${WEEKDAYS[r.weekday]?.slice(0, 3)} ${r.startTime} (${r.durationMin} min)`)
    .join(', ');
}

export function formatSession(startsAt: string, timeZone: string): string {
  return new Date(startsAt).toLocaleString('en-IN', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const STATUS_LABEL: Record<string, string> = {
  due: 'Due',
  pending_approval: 'Waiting for approval',
  partially_paid: 'Part paid',
  paid: 'Paid',
  void: 'Cancelled',
};

export const METHOD_LABEL: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank transfer',
  other: 'Other',
  credit: 'Advance credit',
};

/** "2026-10-01" becomes "October 2026". */
export function monthLabel(period: string): string {
  return new Date(`${period.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function invoiceTitle(kind: string, period: string | null): string {
  return kind === 'admission' || !period ? 'Admission fee' : `Fee for ${monthLabel(period)}`;
}

export function formatDate(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// "Mon · Wed, 5:00 pm". Days sharing a start time are grouped; a day with its own time is listed apart,
// e.g. "Mon, 6:00 pm · Wed, 8:00 pm · Sat, 7:00 am".
export function scheduleText(rules: ScheduleRule[]): string {
  if (rules.length === 0) return 'No schedule yet';
  const clock = (t: string) => {
    const [h = '0', m = '00'] = t.split(':');
    const hh = Number(h);
    return `${hh % 12 || 12}:${m} ${hh < 12 ? 'am' : 'pm'}`;
  };
  const byTime = new Map<string, number[]>();
  for (const r of [...rules].sort((a, b) => a.weekday - b.weekday)) {
    byTime.set(r.startTime, [...(byTime.get(r.startTime) ?? []), r.weekday]);
  }
  return [...byTime.entries()]
    .map(([t, days]) => `${days.map((d) => WEEKDAYS[d]?.slice(0, 3)).join(' · ')}, ${clock(t)}`)
    .join(' · ');
}
