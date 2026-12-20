'use client';

import {
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  IndianRupee,
  Mail,
  Receipt,
  Star,
  Target,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { APP_NAME, BOOKING_URL, SUPPORT_EMAIL } from '@/lib/config';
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
  {
    title: 'Run the month',
    text: 'Mark attendance, record fees and print receipts. Students see their own.',
  },
];

const FEATURES = [
  {
    icon: ClipboardCheck,
    title: 'Attendance in one tap',
    text: 'Open the class, tap who came. Done in under a minute.',
  },
  {
    icon: IndianRupee,
    title: 'Monthly fees and dues',
    text: 'Invoices go out every month. See who owes and how late.',
  },
  {
    icon: CheckCircle2,
    title: '“I paid” requests',
    text: 'Students tell you when they’ve paid. You check and confirm.',
  },
  {
    icon: Receipt,
    title: 'Receipts',
    text: 'A proper receipt for every payment, ready to share or print.',
  },
  {
    icon: Users,
    title: 'Many teachers, one tuition',
    text: 'Add teachers by link. Each sees only their own batches.',
  },
  {
    icon: Bell,
    title: 'Notices and reminders',
    text: 'Tell one batch or everyone. Nudge those with fees pending.',
  },
];

const STUDENT_STEPS = [
  {
    title: 'Get a link or code from your teacher',
    text: 'Ask them, or look for it in their message.',
  },
  {
    title: 'Make your profile, once',
    text: 'Your name, phone and email. It works for every tuition you join.',
  },
  {
    title: 'Your teacher approves, and you’re in',
    text: 'Your classes, attendance and fees show up as soon as they do.',
  },
];

const STUDENT_SEES = [
  {
    icon: CalendarDays,
    title: 'Your next class',
    text: 'The day, the time and the room, so you never miss one.',
  },
  {
    icon: ClipboardCheck,
    title: 'Your attendance',
    text: 'How often you’ve been, class by class, and how it’s going.',
  },
  {
    icon: IndianRupee,
    title: 'Fees and receipts',
    text: 'What’s due, what you’ve paid, and a receipt for each payment.',
  },
  { icon: Bell, title: 'Notices', text: 'Messages from your teacher, in one place.' },
];

function Switch({ audience, onChange }: { audience: Audience; onChange(a: Audience): void }) {
  const options: { key: Audience; label: string }[] = [
    { key: 'teacher', label: 'I run a tuition' },
    { key: 'student', label: 'I’m a student' },
  ];
  return (
    <div
      role="group"
      aria-label="Who is this for"
      className="clay-choice mx-auto w-full max-w-xs lg:mx-0"
    >
      {options.map((o) => (
        <button key={o.key} aria-pressed={audience === o.key} onClick={() => onChange(o.key)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const colors = ['bg-peach', 'bg-skyblue', 'bg-mint', 'bg-lavender'];

function Guide({ student }: { student: boolean }) {
  return (
    <>
      <section id={student ? 'join' : 'how'} className="scroll-mt-24 border-y-2 border-ink bg-card">
        <div className="mx-auto max-w-[75rem] px-5 py-12 sm:px-6 md:py-16">
          <h2 className="text-center text-3xl md:text-4xl">
            {student ? 'How to join' : 'How it works'}
          </h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-3">
            {(student ? STUDENT_STEPS : TEACHER_STEPS).map((s, i) => (
              <li key={s.title} className={`clay-panel p-6 ${colors[i]}`}>
                <span className="clay-icon rounded-full bg-card font-display text-2xl font-semibold">
                  {i + 1}
                </span>
                <h3 className="mb-2 mt-5 text-xl">{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section
        id="features"
        className="mx-auto max-w-[75rem] scroll-mt-24 px-5 py-12 sm:px-6 md:py-16"
      >
        <h2 className="text-center text-3xl md:text-4xl">
          {student ? 'What you’ll see' : 'What you get'}
        </h2>
        <div className={`mt-8 grid gap-5 sm:grid-cols-2 ${student ? '' : 'lg:grid-cols-3'}`}>
          {(student ? STUDENT_SEES : FEATURES).map(({ icon: Icon, title, text }, i) => (
            <Card key={title} className="flex gap-4 p-5">
              <span className={`clay-icon ${colors[i % colors.length]}`}>
                <Icon aria-hidden />
              </span>
              <div>
                <h3 className="text-lg">{title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{text}</p>
              </div>
            </Card>
          ))}
        </div>
        {!student && (
          <p className="mt-6 text-center text-muted-foreground">
            Works in your phone’s browser. Nothing to install.
          </p>
        )}
      </section>
    </>
  );
}

function Preview({ student }: { student: boolean }) {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-lg px-3 sm:px-7">
      {student ? <StudentPreview /> : <AppPreview />}
      <span className="clay-icon absolute -top-6 right-0 h-16 w-16 rotate-12 border-[3px] bg-peach sm:h-20 sm:w-20">
        <Target className="h-9 w-9" />
      </span>
      <span className="clay-icon absolute -left-1 bottom-0 h-14 w-14 -rotate-12 border-[3px] bg-lavender sm:h-16 sm:w-16">
        <BookOpen className="h-8 w-8" />
      </span>
      <span className="clay-icon absolute -right-1 top-1/2 hidden rotate-12 rounded-full border-[3px] bg-mint sm:flex">
        <Star className="fill-amber-300 text-slate-800" />
      </span>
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
        <section className="mx-auto grid max-w-[75rem] items-center gap-14 px-5 py-10 sm:px-6 sm:py-16 lg:grid-cols-2 lg:py-20">
          <div className="text-center lg:text-left">
            <Switch audience={audience} onChange={choose} />
            <h1 className="mt-6 text-4xl font-bold leading-[1.08] sm:text-5xl lg:text-6xl">
              {student ? (
                <>
                  Your classes,
                  <br />
                  <span className="text-primary">attendance & fees</span>
                  <br />
                  in one place.
                </>
              ) : (
                <>
                  Attendance
                  <br />
                  and <span className="text-primary">fees</span> for
                  <br />
                  your tuition.
                </>
              )}
            </h1>
            <p className="mx-auto mt-5 max-w-md text-lg text-muted-foreground lg:mx-0">
              {student
                ? 'See when your next class is, how often you’ve been, and what’s due.'
                : 'Mark who came in one tap. See who owes this month. Send receipts without a register or a calculator.'}
            </p>
            {student && (
              <div className="mx-auto mt-5 max-w-sm text-left lg:mx-0">
                <JoinCodeBox />
              </div>
            )}
            <div
              className={`flex flex-col justify-center gap-4 sm:flex-row lg:justify-start ${student ? '' : 'mt-7'}`}
            >
              <Button asChild size="lg">
                <Link href={student ? '/signup' : '/register'}>
                  {student ? 'Create your profile' : 'Create your tuition'}{' '}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                {student ? (
                  <Link href="/login?as=student">Sign in as a student</Link>
                ) : (
                  <a href="#how">See how it works</a>
                )}
              </Button>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">
              {student ? (
                'No code yet? Make your profile now and join later with your teacher’s link.'
              ) : (
                <>
                  Free for your first month. No card needed.{' '}
                  <Link href="/login" className="font-bold text-primary hover:underline">
                    Already signed up? Sign in
                  </Link>
                </>
              )}
            </p>
          </div>
          <Preview student={student} />
        </section>
        <Guide student={student} />

        {student ? (
          <section className="mx-auto max-w-5xl px-4 py-10 md:py-14">
            <div className="clay-panel bg-lavender px-5 py-8 text-center md:py-12">
              <h2 className="text-2xl font-semibold text-accent-foreground md:text-3xl">
                Ready to join your tuition?
              </h2>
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
        ) : (
          <>
            <section id="pricing" className="mx-auto max-w-5xl scroll-mt-24 px-5 py-10 md:py-14">
              <h2 className="text-center text-3xl md:text-4xl">Simple pricing</h2>
              <p className="mb-5 mt-2 text-center text-muted-foreground">
                Pick the plan that fits your tuition.
              </p>
              <Pricing />
            </section>

            <section id="demo" className="mx-auto max-w-5xl scroll-mt-28 px-5 pb-6">
              <Card className="flex flex-col gap-4 bg-skyblue p-6 md:flex-row md:items-center md:justify-between">
                <div>
                  <h2 className="text-xl font-semibold">Want a walkthrough first?</h2>
                  <p className="mt-1 text-muted-foreground">
                    Book a 15 minute call. We’ll show you around and help set up your first batch.
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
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
              <div className="clay-panel bg-lavender px-5 py-8 text-center md:py-12">
                <h2 className="text-2xl font-semibold text-accent-foreground md:text-3xl">
                  Try it free for a month
                </h2>
                <p className="mx-auto mt-2 max-w-md text-accent-foreground/80">
                  Set up your tuition today. Your first batch can be running before your next class.
                </p>
                <div className="mt-5 flex flex-col items-center gap-3">
                  <Button asChild size="lg">
                    <Link href="/register">Create your tuition</Link>
                  </Button>
                  <Link
                    href="/login"
                    className="text-sm font-medium text-accent-foreground underline-offset-4 hover:underline"
                  >
                    Already have one? Sign in
                  </Link>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="border-t-2 border-ink bg-card">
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
            {student
              ? 'Run a tuition? See the teacher page'
              : 'Student or parent? See the student page'}
          </button>
        </div>
      </footer>
    </div>
  );
}
