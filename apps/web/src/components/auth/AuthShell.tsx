import { Pencil, Star } from 'lucide-react';
import Link from 'next/link';
import { Brand } from '@/components/Brand';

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
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-5 py-8 sm:py-14">
      <div className="text-center">
        <Link href="/" className="inline-flex">
          <Brand />
        </Link>
        <p className="mt-2 text-sm text-muted-foreground">{tagline}</p>
      </div>
      <div className="clay-panel relative mt-7 p-5 sm:p-8">
        <span
          className="clay-icon absolute -right-7 -top-5 hidden rotate-12 bg-mint sm:inline-flex"
          aria-hidden
        >
          <Star className="fill-amber-300 text-slate-800" />
        </span>
        <span
          className="clay-icon absolute -bottom-3 -left-7 hidden -rotate-12 bg-lavender sm:inline-flex"
          aria-hidden
        >
          <Pencil />
        </span>
        {title && <h1 className="text-2xl font-semibold">{title}</h1>}
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        <div className={title ? 'mt-4' : undefined}>{children}</div>
      </div>
      {footer && <div className="mt-7 text-center text-sm text-muted-foreground">{footer}</div>}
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
