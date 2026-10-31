'use client';

import { Check, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export interface PickOption {
  value: string;
  label: string;
}

// A dropdown that looks like a select but opens an app-drawn menu, so it sits right under the
// button on every device (a native <select> list can open in odd places).
export function PickMenu({
  options,
  value,
  placeholder,
  onPick,
  label,
  className,
}: {
  options: PickOption[];
  value?: string | null;
  placeholder: string;
  onPick: (value: string) => void;
  label: string;
  className?: string;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={label}
          className={cn(
            'h-11 w-full justify-between px-3 font-normal',
            !current && 'text-muted-foreground',
            className,
          )}
        >
          <span className="truncate">{current ? current.label : placeholder}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-72 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto"
      >
        {options.map((o) => (
          <DropdownMenuItem
            key={o.value}
            onSelect={() => onPick(o.value)}
            className="justify-between py-2.5"
          >
            {o.label}
            {o.value === value && <Check className="h-4 w-4" aria-hidden />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
