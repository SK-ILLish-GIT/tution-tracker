import {
  BookOpen,
  CalendarDays,
  CalendarOff,
  CheckSquare,
  CreditCard,
  Home,
  Megaphone,
  Receipt,
  Settings,
  Users,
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
    { href: '/batches', label: 'Batches', icon: BookOpen, tab: true },
    { href: '/fees', label: 'Fees', icon: CreditCard, tab: true },
    { href: '/timetable', label: 'Timetable', icon: CalendarDays },
    { href: '/students', label: 'Students', icon: Users },
    { href: '/notices', label: 'Notices', icon: Megaphone },
    { href: '/holidays', label: 'Holidays', icon: CalendarOff },
    { href: '/billing', label: 'Billing', icon: Receipt },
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
