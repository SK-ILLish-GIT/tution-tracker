import { BookOpen } from 'lucide-react';
import { APP_NAME } from '@/lib/config';

export function Brand() {
  return (
    <span className="inline-flex items-center gap-2.5 font-display text-2xl font-semibold text-foreground">
      <span className="clay-icon h-10 w-10 rounded-xl bg-peach">
        <BookOpen className="h-6 w-6" strokeWidth={2.5} aria-hidden />
      </span>
      {APP_NAME}
    </span>
  );
}
