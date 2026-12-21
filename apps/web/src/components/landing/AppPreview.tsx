import { Atom, Check, X } from 'lucide-react';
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
    <div className="clay-panel p-5 sm:p-7" aria-hidden>
      <div className="flex items-center gap-3">
        <span className="clay-icon bg-skyblue">
          <Atom />
        </span>
        <div>
          <div className="font-display text-xl font-semibold">Class 9 Physics</div>
          <div className="text-sm text-muted-foreground">Today, 4:00 pm · Room 1</div>
        </div>
      </div>
      <div className="mt-5 flex justify-between text-sm font-bold">
        <span>Attendance</span>
        <span className="text-primary">3 of 4 here</span>
      </div>
      <div className="mt-2 h-3.5 rounded-full border-2 border-ink bg-muted">
        <div className="h-full w-3/4 rounded-full bg-action" />
      </div>
      <div className="mt-3 divide-y sm:mr-3">
        {ROWS.map((r) => (
          <div key={r.name} className="flex items-center justify-between py-2.5">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-ink bg-lavender text-xs font-bold">
                {r.name
                  .split(' ')
                  .map((w) => w[0])
                  .join('')}
              </span>
              <span className="text-sm font-bold">{r.name}</span>
            </div>
            <span
              className={cn(
                'flex h-7 w-7 items-center justify-center rounded-full border-2 border-ink',
                r.here ? 'bg-mint' : 'bg-peach',
              )}
            >
              {r.here ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
            </span>
          </div>
        ))}
      </div>
      <div className="ml-4 mt-2 flex flex-wrap items-center justify-between gap-x-3 rounded-2xl border-2 border-ink bg-mint px-4 py-3 font-bold">
        <span className="text-sm">Fees collected this month</span>
        <span className="text-lg">₹59,900</span>
      </div>
    </div>
  );
}
