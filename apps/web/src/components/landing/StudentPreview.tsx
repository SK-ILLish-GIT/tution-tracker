import { CalendarDays } from 'lucide-react';

// A small drawing of the student's Home: next class, attendance, and what they owe.
export function StudentPreview() {
  return (
    <div className="clay-panel space-y-5 p-5 sm:p-8" aria-hidden>
      <div>
        <span className="clay-icon mb-3 bg-skyblue">
          <CalendarDays />
        </span>
        <div className="text-sm font-bold text-primary">Next class</div>
        <div className="font-display text-2xl font-semibold">Class 8 Maths</div>
        <div className="text-sm text-muted-foreground">Monday, 3:00 pm · Room 2</div>
      </div>
      <div className="flex items-center gap-4 rounded-2xl border-2 border-ink bg-lavender p-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-4 border-primary bg-card text-sm font-extrabold">
          90%
        </span>
        <div>
          <div className="font-bold">Attendance</div>
          <div className="text-sm text-accent-foreground/80">84 of 93 classes</div>
        </div>
      </div>
      <div className="ml-4 rounded-2xl border-2 border-ink bg-peach p-4">
        <div className="font-bold">₹2,000 overdue</div>
        <div className="text-sm">View fees or report a payment</div>
      </div>
    </div>
  );
}
