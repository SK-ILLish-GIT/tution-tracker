import {
  Bell,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  IndianRupee,
  Mail,
  Receipt,
  Users,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AppPreview } from '@/components/landing/AppPreview';
import { LandingNav } from '@/components/landing/LandingNav';
import { Pricing } from '@/components/landing/Pricing';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { APP_NAME, BOOKING_URL, SUPPORT_EMAIL } from '@/lib/config';

export const metadata: Metadata = {
  title: { absolute: `${APP_NAME}: attendance and fees for your tuition` },
  description:
    'Mark attendance in one tap, track monthly fees and send receipts. Made for tuition teachers and institutes. Free for your first month.',
};

const STEPS = [
  { title: 'Create your tuition', text: 'Add your batches and timings. It takes a few minutes.' },
  {
    title: 'Bring in teachers and students',
    text: 'Share one link. You approve who joins, and each teacher sees only their own batches.',
  },
  { title: 'Run the month', text: 'Mark attendance, record fees and print receipts. Students and parents see their own.' },
];

const FEATURES = [
  { icon: ClipboardCheck, title: 'Attendance in one tap', text: 'Open the class, tap who came. Done in under a minute.' },
  { icon: IndianRupee, title: 'Monthly fees and dues', text: 'Invoices go out every month. See who owes and how late.' },
  { icon: CheckCircle2, title: '“I paid” requests', text: 'Students tell you when they’ve paid. You check and confirm.' },
  { icon: Receipt, title: 'Receipts', text: 'A proper receipt for every payment, ready to share or print.' },
  { icon: Users, title: 'Many teachers, one tuition', text: 'Add teachers by link. Each sees only their own batches.' },
  { icon: Bell, title: 'Notices and reminders', text: 'Tell one batch or everyone. Nudge those with fees pending.' },
];

// The front door: what the product is, what it costs, and a clear way in. Phones first.
export default function Home() {
  return (
    <div className="min-h-screen bg-background">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <LandingNav />

      <main id="main" tabIndex={-1}>
        <section className="mx-auto grid max-w-5xl gap-10 px-4 pb-6 pt-10 md:grid-cols-2 md:items-center md:pb-16 md:pt-20">
          <div>
            <span className="inline-block rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
              For tuition teachers and institutes
            </span>
            <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight md:text-5xl">
              Attendance and fees for your tuition, in one app
            </h1>
            <p className="mt-4 text-base text-muted-foreground md:text-lg">
              Mark who came in one tap. See who owes this month. Send receipts without a register or a calculator.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/register">Create your tuition</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <a href="#how">See how it works</a>
              </Button>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Free for your first month. No card needed.{' '}
              <Link href="/login" className="font-medium text-primary hover:underline">
                Already have a tuition? Sign in
              </Link>
            </p>
          </div>
          <AppPreview />
        </section>

        <section id="how" className="mx-auto max-w-5xl scroll-mt-16 px-4 py-10 md:py-14">
          <h2 className="text-2xl font-semibold">How it works</h2>
          <ol className="mt-5 grid gap-3 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <Card className="h-full p-4">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground">
                    {i + 1}
                  </span>
                  <h3 className="mt-3 font-medium">{s.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
                </Card>
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto max-w-5xl px-4 py-6 md:py-10">
          <h2 className="text-2xl font-semibold">What you get</h2>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <Card key={title} className="flex gap-3 p-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <h3 className="font-medium">{title}</h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">{text}</p>
                </div>
              </Card>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Works in your phone’s browser. Nothing to install. Students don’t sign up here: they join with their teacher’s
            link.
          </p>
        </section>

        <section id="pricing" className="mx-auto max-w-5xl scroll-mt-16 px-4 py-10 md:py-14">
          <h2 className="text-2xl font-semibold">Simple pricing</h2>
          <p className="mb-5 mt-1 text-muted-foreground">Pick the plan that fits your tuition.</p>
          <Pricing />
        </section>

        <section id="demo" className="mx-auto max-w-5xl scroll-mt-16 px-4 pb-6">
          <Card className="flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Want a walkthrough first?</h2>
              <p className="mt-1 text-muted-foreground">
                Book a 15 minute call. We’ll show you around and help set up your first batch.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button asChild>
                <a href={BOOKING_URL} target="_blank" rel="noreferrer">
                  <CalendarDays className="h-4 w-4" aria-hidden /> Book a call
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={`mailto:${SUPPORT_EMAIL}`}>
                  <Mail className="h-4 w-4" aria-hidden /> Email us
                </a>
              </Button>
            </div>
          </Card>
        </section>

        <section className="mx-auto max-w-5xl px-4 py-10 md:py-14">
          <div className="rounded-2xl bg-accent px-5 py-8 text-center md:py-12">
            <h2 className="text-2xl font-semibold text-accent-foreground md:text-3xl">Try it free for a month</h2>
            <p className="mx-auto mt-2 max-w-md text-accent-foreground/80">
              Set up your tuition today. Your first batch can be running before your next class.
            </p>
            <div className="mt-5 flex flex-col items-center gap-3">
              <Button asChild size="lg">
                <Link href="/register">Create your tuition</Link>
              </Button>
              <Link href="/login" className="text-sm font-medium text-accent-foreground underline-offset-4 hover:underline">
                Already have one? Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-5xl flex-col gap-1 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:justify-between">
          <span>
            © {new Date().getFullYear()} {APP_NAME}
          </span>
          <span>Student or parent? Ask your teacher for their link.</span>
        </div>
      </footer>
    </div>
  );
}
