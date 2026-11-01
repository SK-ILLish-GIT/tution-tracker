'use client';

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
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { APP_NAME, BOOKING_URL, SUPPORT_EMAIL } from '@/lib/config';
import { cn } from '@/lib/utils';
import { AppPreview } from './AppPreview';
import { JoinCodeBox } from './JoinCodeBox';
import { LandingNav } from './LandingNav';
import { Pricing } from './Pricing';
import { StudentPreview } from './StudentPreview';

type Audience = 'teacher' | 'student';
const KEY = 'landing-audience';

const TEACHER_STEPS = [
  { title: 'Create your tuition', text: 'Add your batches and timings. It takes a few minutes.' },
  {
    title: 'Bring in teachers and students',
    text: 'Share one link or code. You approve who joins, and each teacher sees only their own batches.',
  },
  { title: 'Run the month', text: 'Mark attendance, record fees and print receipts. Students see their own.' },
];

const FEATURES = [
  { icon: ClipboardCheck, title: 'Attendance in one tap', text: 'Open the class, tap who came. Done in under a minute.' },
  { icon: IndianRupee, title: 'Monthly fees and dues', text: 'Invoices go out every month. See who owes and how late.' },
  { icon: CheckCircle2, title: '“I paid” requests', text: 'Students tell you when they’ve paid. You check and confirm.' },
  { icon: Receipt, title: 'Receipts', text: 'A proper receipt for every payment, ready to share or print.' },
  { icon: Users, title: 'Many teachers, one tuition', text: 'Add teachers by link. Each sees only their own batches.' },
  { icon: Bell, title: 'Notices and reminders', text: 'Tell one batch or everyone. Nudge those with fees pending.' },
];

const STUDENT_STEPS = [
  { title: 'Get a link or code from your teacher', text: 'Ask them, or look for it in their message.' },
  { title: 'Make your profile, once', text: 'Your name, phone and email. It works for every tuition you join.' },
  { title: 'Your teacher approves, and you’re in', text: 'Your classes, attendance and fees show up as soon as they do.' },
];

const STUDENT_SEES = [
  { icon: CalendarDays, title: 'Your next class', text: 'The day, the time and the room, so you never miss one.' },
  { icon: ClipboardCheck, title: 'Your attendance', text: 'How often you’ve been, class by class, and how it’s going.' },
  { icon: IndianRupee, title: 'Fees and receipts', text: 'What’s due, what you’ve paid, and a receipt for each payment.' },
  { icon: Bell, title: 'Notices', text: 'Messages from your teacher, in one place.' },
];

function Switch({ audience, onChange }: { audience: Audience; onChange(a: Audience): void }) {
  const options: { key: Audience; label: string }[] = [
    { key: 'teacher', label: 'I run a tuition' },
    { key: 'student', label: 'I’m a student' },
  ];
  return (
    <div role="group" aria-label="Who is this for" className="mx-auto flex w-full max-w-xs rounded-full bg-muted p-1">
      {options.map((o) => (
        <button
          key={o.key}
          aria-pressed={audience === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            'flex-1 rounded-full px-3 py-2 text-sm font-medium text-muted-foreground transition-colors',
            audience === o.key && 'bg-primary text-primary-foreground shadow-sm',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// The page. A switch at the top changes it for a teacher or a student; the choice is remembered.
export function LandingBody() {
  const [audience, setAudience] = useState<Audience>('teacher');

  useEffect(() => {
    // A link can choose (?for=student); otherwise the last choice; otherwise a teacher.
    const asked = new URLSearchParams(window.location.search).get('for');
    if (asked === 'student' || asked === 'teacher') return setAudience(asked);
    try {
      const saved = localStorage.getItem(KEY);
      if (saved === 'student' || saved === 'teacher') setAudience(saved);
    } catch {
      // Storage can be blocked; a teacher is the default.
    }
  }, []);

  const choose = useCallback((a: Audience) => {
    setAudience(a);
    try {
      localStorage.setItem(KEY, a);
    } catch {
      // Nothing depends on it.
    }
  }, []);

  const student = audience === 'student';

  return (
    <div className="min-h-screen bg-background">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <LandingNav audience={audience} />

      <main id="main" tabIndex={-1}>
        <div className="mx-auto max-w-5xl px-4 pt-5">
          <Switch audience={audience} onChange={choose} />
        </div>

        {student ? (
          <>
            <section className="mx-auto grid max-w-5xl gap-10 px-4 pb-6 pt-8 md:grid-cols-2 md:items-center md:pb-16 md:pt-14">
              <div>
                <span className="inline-block rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
                  For students
                </span>
                <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight md:text-5xl">
                  Your classes, attendance and fees in one place
                </h1>
                <p className="mt-4 text-base text-muted-foreground md:text-lg">
                  See when your next class is, how often you’ve been, and what’s due.
                </p>
                <div className="mt-6 max-w-sm">
                  <JoinCodeBox />
                </div>
                <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                  <Button asChild size="lg">
                    <Link href="/signup">Create your profile</Link>
                  </Button>
                  <Button asChild size="lg" variant="outline">
                    <Link href="/login?as=student">Sign in as a student</Link>
                  </Button>
                </div>
                <p className="mt-3 text-sm text-muted-foreground">
                  No code yet? Make your profile now and join later with the link your teacher sends.
                </p>
              </div>
              <StudentPreview />
            </section>

            <section id="join" className="mx-auto max-w-5xl scroll-mt-16 px-4 py-10 md:py-14">
              <h2 className="text-2xl font-semibold">How to join</h2>
              <ol className="mt-5 grid gap-3 md:grid-cols-3">
                {STUDENT_STEPS.map((s, i) => (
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
              <h2 className="text-2xl font-semibold">What you’ll see</h2>
              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {STUDENT_SEES.map(({ icon: Icon, title, text }) => (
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
            </section>

            <section className="mx-auto max-w-5xl px-4 py-10 md:py-14">
              <div className="rounded-2xl bg-accent px-5 py-8 text-center md:py-12">
                <h2 className="text-2xl font-semibold text-accent-foreground md:text-3xl">Ready to join your tuition?</h2>
                <div className="mt-5 flex flex-col items-center gap-3">
                  <Button asChild size="lg">
                    <Link href="/signup">Create your profile</Link>
                  </Button>
                  <Link
                    href="/login?as=student"
                    className="text-sm font-medium text-accent-foreground underline-offset-4 hover:underline"
                  >
                    Already have one? Sign in
                  </Link>
                </div>
              </div>
            </section>
          </>
        ) : (
          <>
            <section className="mx-auto grid max-w-5xl gap-10 px-4 pb-6 pt-8 md:grid-cols-2 md:items-center md:pb-16 md:pt-14">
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
                {TEACHER_STEPS.map((s, i) => (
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
                Works in your phone’s browser. Nothing to install. Students join with a link or a code from you, and you
                approve each one.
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
          </>
        )}
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-5xl flex-col gap-1 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:justify-between">
          <span>
            © {new Date().getFullYear()} {APP_NAME}
          </span>
          <button
            className="text-left font-medium text-primary hover:underline"
            onClick={() => {
              choose(student ? 'teacher' : 'student');
              window.scrollTo({ top: 0 });
            }}
          >
            {student ? 'Run a tuition? See the teacher page' : 'Student or parent? See the student page'}
          </button>
        </div>
      </footer>
    </div>
  );
}
