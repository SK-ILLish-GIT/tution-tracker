import {
  BookOpen,
  CalendarDays,
  CheckSquare,
  CreditCard,
  Home,
  Megaphone,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/paths';

export interface NavItem {
  href: string; // relative to the role base; '' is Home
  label: string;
  icon: LucideIcon;
  /** Shown in the phone bottom bar; the rest go under More. */
  tab?: boolean;
}

export const NAV: Record<Role, NavItem[]> = {
  teacher: [
    { href: '', label: 'Home', icon: Home, tab: true },
    { href: '/classes', label: 'Classes', icon: CalendarDays, tab: true },
    { href: '/batches', label: 'Batches', icon: BookOpen, tab: true },
    { href: '/fees', label: 'Fees', icon: CreditCard, tab: true },
    { href: '/notices', label: 'Notices', icon: Megaphone },
    { href: '/settings', label: 'Settings', icon: Settings },
  ],
  student: [
    { href: '', label: 'Home', icon: Home, tab: true },
    { href: '/attendance', label: 'Attendance', icon: CheckSquare, tab: true },
    { href: '/fees', label: 'Fees', icon: CreditCard, tab: true },
    { href: '/notices', label: 'Notices', icon: Megaphone, tab: true },
  ],
};

export function isActive(pathname: string, base: string, href: string): boolean {
  const full = base + href;
  return href === '' ? pathname === base : pathname === full || pathname.startsWith(full + '/');
}
