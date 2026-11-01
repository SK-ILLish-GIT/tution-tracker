'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

// A labelled input. Password fields get a button that shows or hides what was typed.
export function AuthField({
  label,
  name,
  type = 'text',
  hint,
  aside,
  ...rest
}: {
  label: string;
  name: string;
  type?: string;
  hint?: React.ReactNode;
  /** Sits opposite the label, for example "Forgot?". */
  aside?: React.ReactNode;
  required?: boolean;
  autoComplete?: string;
  minLength?: number;
  defaultValue?: string;
  placeholder?: string;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {aside && <span className="text-sm">{aside}</span>}
      </div>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={isPassword && shown ? 'text' : type}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={isPassword ? 'pr-10' : undefined}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShown((s) => !s)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
