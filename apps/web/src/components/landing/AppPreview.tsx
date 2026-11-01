import { Check, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const ROWS = [
  { name: 'Aarav Sharma', here: true },
  { name: 'Diya Patel', here: false },
  { name: 'Kavya Reddy', here: true },
  { name: 'Rohan Das', here: true },
];

// A small drawing of the attendance screen, so the page shows the product rather than only describing it.
export function AppPreview() {
  return (
    <div className="relative mx-auto w-full max-w-sm pb-10" aria-hidden>
      <Card className="rounded-3xl p-4 shadow-lg">
        <div className="flex items-start justify-between">
          <div>
            <div className="font-semibold">Class 9 Physics</div>
            <div className="text-xs text-muted-foreground">Today, 4:00 pm · Room 1</div>
          </div>
          <span className="rounded-full bg-success/15 px-2 py-0.5 text-xs font-medium text-success">3 of 4 here</span>
        </div>
        <div className="mt-3 divide-y">
          {ROWS.map((r) => (
            <div key={r.name} className="flex items-center justify-between py-2.5">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-xs font-medium text-accent-foreground">
                  {r.name
                    .split(' ')
                    .map((w) => w[0])
                    .join('')}
                </span>
                <span className="text-sm">{r.name}</span>
              </div>
              <span
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-full',
                  r.here ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive',
                )}
              >
                {r.here ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
              </span>
            </div>
          ))}
        </div>
      </Card>
      <Card className="absolute -bottom-0 right-0 w-60 rounded-2xl p-3 shadow-lg sm:-right-4">
        <div className="text-xs text-muted-foreground">Fees this month</div>
        <div className="flex items-baseline justify-between">
          <span className="text-lg font-semibold">₹59,900</span>
          <span className="text-xs text-destructive">₹13,700 overdue</span>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-muted">
          <div className="h-1.5 w-3/5 rounded-full bg-success" />
        </div>
      </Card>
    </div>
  );
}
