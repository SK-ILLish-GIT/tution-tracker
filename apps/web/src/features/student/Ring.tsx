import { cn } from '@/lib/utils';

// A percentage as a ring. Blue normally, amber when below the teacher's warning level.
export function Ring({
  percent,
  warnBelow,
  size = 56,
  className,
}: {
  percent: number | null;
  warnBelow?: number;
  size?: number;
  className?: string;
}) {
  const rounded = percent === null ? null : Math.round(percent);
  const p = rounded ?? 0;
  const color =
    rounded !== null && warnBelow !== undefined && rounded < warnBelow
      ? 'var(--warning)'
      : 'var(--primary)';
  return (
    <div
      role="img"
      aria-label={rounded === null ? 'No classes yet' : `${rounded} percent`}
      className={cn('flex shrink-0 items-center justify-center rounded-full', className)}
      style={{
        width: size,
        height: size,
        background: `conic-gradient(hsl(${color}) ${p * 3.6}deg, hsl(var(--ui-muted)) 0)`,
      }}
    >
      <span
        className="flex items-center justify-center rounded-full bg-card text-sm font-semibold"
        style={{ width: size - 12, height: size - 12 }}
      >
        {rounded === null ? '–' : `${rounded}%`}
      </span>
    </div>
  );
}
