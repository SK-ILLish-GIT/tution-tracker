import { formatMoney } from '@/lib/format';

// One bill in a list. The amount always sits on the right, and any buttons get their own line below.
export function BillItem({
  heading,
  badge,
  meta,
  amount,
  left,
  actions,
  children,
}: {
  heading: React.ReactNode;
  badge?: React.ReactNode;
  meta: React.ReactNode;
  amount: number;
  /** Still owed, when part of it has been paid. */
  left?: number;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {heading}
            {badge}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">{meta}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-medium">{formatMoney(amount)}</div>
          {left !== undefined && left > 0 && left < amount && (
            <div className="text-xs text-muted-foreground">{formatMoney(left)} left</div>
          )}
        </div>
      </div>
      {actions && <div className="mt-3 flex justify-end gap-2">{actions}</div>}
      {children}
    </div>
  );
}
