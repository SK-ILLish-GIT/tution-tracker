import { cn } from '@/lib/utils';

const W = 300;
const H = 110;
const PAD = 6;

/** "2026-10-01" becomes "Oct", or "Oct ’26" when the year is wanted. */
export function shortMonth(month: string, withYear = false): string {
  const d = new Date(`${month}T00:00:00Z`);
  const name = d.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
  return withYear ? `${name} ’${String(d.getUTCFullYear()).slice(2)}` : name;
}

function Axis({ months }: { months: string[] }) {
  if (months.length === 0) return null;
  if (months.length === 1)
    return (
      <div className="mt-1 text-center text-[11px] text-muted-foreground" aria-hidden>
        {shortMonth(months[0]!, true)}
      </div>
    );
  return (
    <div className="mt-1 flex justify-between text-[11px] text-muted-foreground" aria-hidden>
      <span>{shortMonth(months[0]!, true)}</span>
      {months.length > 2 && <span>{shortMonth(months[Math.floor((months.length - 1) / 2)]!)}</span>}
      <span>{shortMonth(months.at(-1)!, true)}</span>
    </div>
  );
}

/** Two bars a month: the grey one is the first series, the coloured one the second. */
export function PairedBars({
  months,
  a,
  b,
  label,
  format,
}: {
  months: string[];
  a: number[];
  b: number[];
  label: string;
  format: (n: number) => string;
}) {
  const max = Math.max(1, ...a, ...b);
  const slot = (W - PAD * 2) / months.length;
  const gap = Math.min(1, slot / 10);
  const bar = Math.min(14, slot / 2 - 2 * gap);
  const y = (v: number) => H - PAD - (v / max) * (H - PAD * 2);
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">Up to {format(max)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
        <line
          x1={PAD}
          x2={W - PAD}
          y1={H - PAD}
          y2={H - PAD}
          className="stroke-border"
          strokeWidth={1}
        />
        {months.map((m, i) => {
          const x = PAD + slot * i + slot / 2;
          return (
            <g key={m}>
              <title>{`${shortMonth(m, true)}: ${a[i] !== undefined ? format(a[i]!) : ''} billed, ${b[i] !== undefined ? format(b[i]!) : ''} received`}</title>
              <rect
                x={x - bar - gap}
                y={y(a[i] ?? 0)}
                width={bar}
                height={H - PAD - y(a[i] ?? 0)}
                rx={2}
                className="fill-muted-foreground/40"
              />
              <rect
                x={x + gap}
                y={y(b[i] ?? 0)}
                width={bar}
                height={H - PAD - y(b[i] ?? 0)}
                rx={2}
                className="fill-primary"
              />
            </g>
          );
        })}
      </svg>
      <Axis months={months} />
    </div>
  );
}

/** One line, scaled to its own largest value. */
export function Line({
  months,
  values,
  label,
  className,
}: {
  months: string[];
  values: number[];
  label: string;
  className?: string;
}) {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? (W - PAD * 2) / (values.length - 1) : 0;
  const pts = values.map(
    (v, i) =>
      [values.length === 1 ? W / 2 : PAD + step * i, H - PAD - (v / max) * (H - PAD * 2)] as const,
  );
  const path = pts
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
        <line
          x1={PAD}
          x2={W - PAD}
          y1={H - PAD}
          y2={H - PAD}
          className="stroke-border"
          strokeWidth={1}
        />
        <path
          d={path}
          fill="none"
          strokeWidth={2}
          strokeLinejoin="round"
          className={cn('stroke-primary', className)}
        />
        {pts.map(([x, y], i) => (
          <circle key={months[i]} cx={x} cy={y} r={3} className={cn('fill-primary', className)}>
            <title>{`${shortMonth(months[i]!, true)}: ${values[i]}`}</title>
          </circle>
        ))}
      </svg>
      <Axis months={months} />
    </div>
  );
}

/** A row with a label, a bar scaled to the largest row, and a count. */
export function BarRow({ label, count, max }: { label: string; count: number; max: number }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-24 shrink-0 text-muted-foreground">{label}</span>
      <div className="h-2 flex-1 rounded-full bg-muted" aria-hidden>
        <div
          className="h-2 rounded-full bg-primary"
          style={{ width: `${max > 0 ? Math.round((count / max) * 100) : 0}%` }}
        />
      </div>
      <span className="w-8 text-right tabular-nums">{count}</span>
    </div>
  );
}
