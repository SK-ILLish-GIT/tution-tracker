import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef } from 'react';
import { cn } from '@/lib/utils';

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The week containing the selected day, Monday to Sunday. A dot marks a weekday on which any batch
// meets. Arrows or a sideways swipe move a week and keep the same weekday selected.
export function WeekStrip({
  classWeekdays,
  today,
  selected,
  onSelect,
}: {
  classWeekdays: Set<number>;
  today: Date;
  selected: string;
  onSelect: (isoDate: string) => void;
}) {
  const anchor = new Date(`${selected}T12:00:00`);
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() - ((anchor.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });

  const shift = (weeks: number) => {
    const d = new Date(anchor);
    d.setDate(d.getDate() + weeks * 7);
    onSelect(iso(d));
  };
  const startX = useRef<number | null>(null);

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => shift(-1)}
        aria-label="Previous week"
        className="rounded-full p-1 text-muted-foreground hover:bg-accent"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <ol
        className="flex flex-1 gap-1 touch-pan-y"
        aria-label="Week"
        onTouchStart={(e) => (startX.current = e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          const end = e.changedTouches[0]?.clientX;
          if (startX.current !== null && end !== undefined && Math.abs(end - startX.current) > 50)
            shift(end < startX.current ? 1 : -1);
          startX.current = null;
        }}
      >
        {days.map((d) => {
          const isToday = d.toDateString() === today.toDateString();
          const key = iso(d);
          const has = classWeekdays.has(d.getDay());
          return (
            <li key={key} className="flex-1">
              <button
                type="button"
                onClick={() => onSelect(key)}
                aria-pressed={key === selected}
                aria-current={isToday ? 'date' : undefined}
                className={cn(
                  'flex w-full flex-col items-center gap-1 rounded-xl py-2 text-xs text-muted-foreground hover:bg-accent',
                  key === selected && 'bg-accent text-accent-foreground',
                  isToday && key !== selected && 'ring-1 ring-primary',
                )}
              >
                <span>{LETTERS[d.getDay()]}</span>
                <span className="text-sm font-semibold text-foreground">{d.getDate()}</span>
                <span
                  className={cn('h-1.5 w-1.5 rounded-full', has ? 'bg-primary' : 'bg-transparent')}
                  aria-label={has ? 'Has classes' : undefined}
                />
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        onClick={() => shift(1)}
        aria-label="Next week"
        className="rounded-full p-1 text-muted-foreground hover:bg-accent"
      >
        <ChevronRight className="h-5 w-5" />
      </button>
    </div>
  );
}
