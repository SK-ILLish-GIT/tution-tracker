'use client';

import { LogOut, Moon, Repeat, Settings, Sun, UserRound } from 'lucide-react';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/lib/auth';
import { basePath } from '@/lib/paths';
import { toast } from 'sonner';
import { describeError } from '@/lib/api';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

// The avatar menu: your profile, settings (teachers), a light/dark switch, and sign out.
export function ProfileMenu() {
  const { slug } = useParams<{ slug: string }>();
  const { user, signOut, switchRole } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!user || user.role === 'person') return null;
  const base = basePath(slug, user.role);
  const dark = mounted && resolvedTheme === 'dark';
  // An admin who also teaches can switch views; the other view's home opens.
  const other = user.roles?.find((r) => r !== user.role && (r === 'admin' || r === 'teacher'));
  async function changeView() {
    if (other !== 'admin' && other !== 'teacher') return;
    try {
      await switchRole(other);
      router.push(basePath(slug, other));
    } catch (err) {
      toast.error(describeError(err));
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Your account">
          <Avatar className="h-9 w-9 border-2 border-ink">
            <AvatarFallback className="bg-peach text-xs font-extrabold text-foreground">
              {initials(user.fullName)}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <div className="font-medium">{user.fullName}</div>
          <div className="truncate text-xs text-muted-foreground">{user.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={`${base}/profile`}>
            <UserRound className="mr-2 h-4 w-4" /> Profile
          </Link>
        </DropdownMenuItem>
        {user.role === 'admin' && (
          <DropdownMenuItem asChild>
            <Link href={`${base}/settings`}>
              <Settings className="mr-2 h-4 w-4" /> Settings
            </Link>
          </DropdownMenuItem>
        )}
        {other && (
          <DropdownMenuItem onSelect={() => void changeView()}>
            <Repeat className="mr-2 h-4 w-4" /> Switch to {other === 'admin' ? 'Admin' : 'Teacher'}{' '}
            view
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault(); // keep the menu open so the change is visible
            setTheme(dark ? 'light' : 'dark');
          }}
        >
          {dark ? <Sun className="mr-2 h-4 w-4" /> : <Moon className="mr-2 h-4 w-4" />}
          {dark ? 'Switch to light' : 'Switch to dark'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => signOut().then(() => router.push('/login'))}>
          <LogOut className="mr-2 h-4 w-4" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
