'use client';

import { useRef } from 'react';
import { cn } from '@/lib/utils';

// Six (or n) single-digit boxes for a code. Typing moves ahead, Backspace moves back, and a
// pasted code fills every box.
export function OtpBoxes({
  value,
  onChange,
  length = 6,
  disabled,
  label,
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  length?: number;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');
  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

  return (
    <div role="group" aria-label={label} className={cn('flex justify-center gap-2', className)}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1} of ${length}`}
          className="h-12 w-10 rounded-lg border border-input bg-background text-center text-xl font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          onChange={(e) => {
            const typed = e.target.value.replace(/\D/g, '');
            if (!typed) return;
            // Several digits at once (SMS autofill, a fast typist): fill from this box onward.
            const next = (
              value.slice(0, i) +
              (typed.length > 1 ? typed : typed[typed.length - 1]) +
              value.slice(i + (typed.length > 1 ? typed.length : 1))
            ).slice(0, length);
            onChange(next);
            focus(i + Math.min(typed.length, length));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace') {
              e.preventDefault();
              if (d) onChange(value.slice(0, i) + value.slice(i + 1));
              else {
                onChange(value.slice(0, Math.max(0, i - 1)) + value.slice(i));
                focus(i - 1);
              }
            } else if (e.key === 'ArrowLeft') focus(i - 1);
            else if (e.key === 'ArrowRight') focus(i + 1);
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
            if (!pasted) return;
            e.preventDefault();
            onChange(pasted);
            focus(pasted.length);
          }}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}
