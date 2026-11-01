import { Card } from '@/components/ui/card';

// A small drawing of the student's Home: next class, attendance, and what they owe.
export function StudentPreview() {
  return (
    <div className="mx-auto w-full max-w-sm space-y-3 pb-2" aria-hidden>
      <Card className="rounded-3xl p-4 shadow-lg">
        <div className="text-xs text-muted-foreground">Next class</div>
        <div className="font-semibold">Class 8 Maths</div>
        <div className="text-sm text-muted-foreground">Monday, 3:00 pm · Room 2</div>
      </Card>
      <Card className="flex items-center gap-4 rounded-2xl bg-accent p-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-full border-4 border-primary text-sm font-semibold">
          90%
        </span>
        <div>
          <div className="font-medium text-accent-foreground">Attendance</div>
          <div className="text-sm text-accent-foreground/80">84 of 93 classes</div>
        </div>
      </Card>
      <Card className="rounded-2xl border-destructive/40 bg-destructive/10 p-4">
        <div className="font-medium text-destructive">₹2,000 overdue</div>
        <div className="text-sm text-destructive/90">Tap to see fees or tell your teacher you paid</div>
      </Card>
    </div>
  );
}
