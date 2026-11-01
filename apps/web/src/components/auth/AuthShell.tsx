import { School } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { APP_NAME } from '@/lib/config';

// The frame every signed-out page shares: the app mark on top, then one card.
export function AuthShell({
  title,
  subtitle,
  tagline = 'Attendance and fees for your tuition',
  children,
  footer,
}: {
  title?: string;
  tagline?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col px-4 py-8">
      <div className="text-center">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <School className="h-6 w-6" aria-hidden />
        </div>
        <div className="mt-2 text-xl font-semibold">{APP_NAME}</div>
        <p className="text-sm text-muted-foreground">{tagline}</p>
      </div>
      <Card className="mt-6 p-5">
        {title && <h1 className="text-lg font-semibold">{title}</h1>}
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        <div className={title ? 'mt-4' : undefined}>{children}</div>
      </Card>
      {footer && <div className="mt-5 text-center text-sm text-muted-foreground">{footer}</div>}
    </main>
  );
}

/** A reserved line for an error, so showing one never moves what is below it. */
export function AuthError({ message }: { message: string | null }) {
  return (
    <div className="min-h-10 text-sm text-destructive" role="alert" aria-live="polite">
      {message}
    </div>
  );
}
