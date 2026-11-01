import {
  BookOpen,
  CalendarDays,
  CheckSquare,
  CreditCard,
  Home,
  Megaphone,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/paths';

export interface NavItem {
  href: string; // relative to the role base; '' is Home
  label: string;
  icon: LucideIcon;
  /** Shown in the phone bottom bar. */
  tab?: boolean;
}

export const NAV: Record<Role, NavItem[]> = {
  admin: [
    { href: '', label: 'Home', icon: Home, tab: true },
    { href: '/batches', label: 'Batches', icon: BookOpen, tab: true },
    { href: '/teachers', label: 'Teachers', icon: Users, tab: true },
    { href: '/fees', label: 'Fees', icon: CreditCard, tab: true },
    { href: '/notices', label: 'Notices', icon: Megaphone, tab: true },
  ],
  teacher: [
    { href: '', label: 'Home', icon: Home, tab: true },
    { href: '/classes', label: 'Classes', icon: CalendarDays, tab: true },
    { href: '/batches', label: 'Batches', icon: BookOpen, tab: true },
    { href: '/fees', label: 'Fees', icon: CreditCard, tab: true },
    { href: '/notices', label: 'Notices', icon: Megaphone, tab: true },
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
