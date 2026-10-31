import Link from 'next/link';
import { cn } from '@/lib/utils';

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// This week, Monday to Sunday. A dot marks a weekday on which any batch meets.
export function WeekStrip({
  classWeekdays,
  today,
  base,
}: {
  classWeekdays: Set<number>;
  today: Date;
  base: string;
}) {
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
  return (
    <ol className="flex gap-1" aria-label="This week">
      {days.map((d) => {
        const isToday = d.toDateString() === today.toDateString();
        const has = classWeekdays.has(d.getDay());
        return (
          <li key={d.toISOString()} className="flex-1">
            <Link
              href={`${base}/timetable?date=${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`}
              aria-current={isToday ? 'date' : undefined}
              className={cn(
                'flex flex-col items-center gap-1 rounded-xl py-2 text-xs text-muted-foreground hover:bg-accent',
                isToday && 'bg-accent text-accent-foreground',
              )}
            >
              <span>{LETTERS[d.getDay()]}</span>
              <span className="text-sm font-semibold text-foreground">{d.getDate()}</span>
              <span
                className={cn('h-1.5 w-1.5 rounded-full', has ? 'bg-primary' : 'bg-transparent')}
                aria-label={has ? 'Has classes' : undefined}
              />
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
