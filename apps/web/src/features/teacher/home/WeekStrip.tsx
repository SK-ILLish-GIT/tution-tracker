import { addDays, weekOf } from '@/lib/dates';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef } from 'react';
import { cn } from '@/lib/utils';

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// The week containing the selected day, Monday to Sunday. A dot marks a weekday on which any batch
// meets. Arrows or a sideways swipe move a week and keep the same weekday selected.
export function WeekStrip({
  classWeekdays,
  today,
  selected,
  onSelect,
}: {
  classWeekdays: Set<number>;
  today: string;
  selected: string;
  onSelect: (isoDate: string) => void;
}) {
  const days = weekOf(selected);
  const shift = (weeks: number) => onSelect(addDays(selected, weeks * 7));
  const startX = useRef<number | null>(null);

  return (
    <div className="clay-card flex items-center gap-1 p-1 sm:p-3 lg:col-span-2">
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
        {days.map((key) => {
          const d = new Date(key);
          const isToday = key === today;
          const has = classWeekdays.has(d.getUTCDay());
          return (
            <li key={key} className="flex-1">
              <button
                type="button"
                onClick={() => onSelect(key)}
                aria-pressed={key === selected}
                aria-current={isToday ? 'date' : undefined}
                className={cn(
                  'flex w-full flex-col items-center gap-1 rounded-xl border-2 border-transparent py-2 text-xs font-bold text-muted-foreground hover:bg-accent',
                  key === selected && 'border-ink bg-skyblue text-foreground hover:bg-skyblue',
                  isToday && key !== selected && 'ring-1 ring-primary',
                )}
              >
                <span>{LETTERS[d.getUTCDay()]}</span>
                <span className="text-sm font-semibold text-foreground">{d.getUTCDate()}</span>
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
