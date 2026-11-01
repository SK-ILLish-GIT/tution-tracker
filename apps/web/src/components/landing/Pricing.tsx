'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Plan {
  plan: string;
  family: string;
  label: string;
  maxTeachers: number | null;
  maxStudents: number | null;
  monthlyPrice: number | null;
}

// The plans, read from the same list the platform team edits, so the page never goes stale.
export function Pricing() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [family, setFamily] = useState<string | null>(null);

  useEffect(() => {
    api<{ plans: Plan[] }>('/public/plans')
      .then((r) => setPlans(r.plans))
      .catch(() => setFailed(true));
  }, []);

  const families = [...new Set(plans?.map((p) => p.family) ?? [])];
  const shown = family ?? families[0] ?? null;
  const options = plans?.filter((p) => p.family === shown) ?? [];
  const teachers = options[0]?.maxTeachers;

  return (
    <div>
      {plans === null && !failed && <Skeleton className="h-40 w-full rounded-xl" />}
      {failed && (
        <p className="text-sm text-muted-foreground">
          We couldn’t load the prices just now. Ask us and we’ll send them.
        </p>
      )}
      {plans && (
        <>
          <div role="group" aria-label="Plan type" className="inline-flex rounded-md bg-muted p-1">
            {families.map((f) => (
              <button
                key={f}
                aria-pressed={f === shown}
                onClick={() => setFamily(f)}
                className={cn(
                  'rounded-sm px-4 py-1.5 text-sm font-medium text-muted-foreground',
                  f === shown && 'bg-background text-foreground shadow-sm',
                )}
              >
                {f}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {teachers === 1
              ? 'For one teacher running their own tuition.'
              : teachers
                ? `For a tuition with up to ${teachers} teachers.`
                : 'For a tuition with many teachers.'}
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {options.map((p) => (
              <Card key={p.plan} className="flex flex-col p-4">
                <div className="font-medium">{p.plan}</div>
                <div className="mt-1 text-2xl font-semibold">
                  {p.monthlyPrice === null ? '—' : formatMoney(p.monthlyPrice)}
                  <span className="text-sm font-normal text-muted-foreground"> a month</span>
                </div>
                <div className="mt-2 text-sm text-muted-foreground">
                  {p.maxStudents === null ? 'Any number of students' : `Up to ${p.maxStudents} students`}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
      <Card className="mt-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="font-medium">Custom</div>
          <p className="text-sm text-muted-foreground">
            Bigger than these, or something special in mind? We’ll set a plan and price that suits you.
          </p>
        </div>
        <Button variant="outline" asChild className="shrink-0">
          <a href="#demo">Talk to us</a>
        </Button>
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">
        Your first month is free. After that you’re billed once a month, and you can change plan any time.
      </p>
    </div>
  );
}
