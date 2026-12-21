'use client';

import { ThemeProvider } from 'next-themes';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
      <Toaster
        richColors
        closeButton
        mobileOffset={{ bottom: 'calc(5rem + env(safe-area-inset-bottom))' }}
      />
    </ThemeProvider>
  );
}
