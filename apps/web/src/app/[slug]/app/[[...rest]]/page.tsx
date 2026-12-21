'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { SessionLoading } from '@/components/auth/SessionLoading';
import { useAuth } from '@/lib/auth';
import { basePath } from '@/lib/paths';

// Old links (/<workspace>/app/...) keep working: send them to the same screen under the role's URL.
export default function LegacyRedirect() {
  const { slug, rest } = useParams<{ slug: string; rest?: string[] }>();
  const router = useRouter();
  const { loading, user } = useAuth();
  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/login?workspace=${slug}`);
    else if (user.role === 'person') router.replace('/me');
    else router.replace(basePath(slug, user.role) + (rest?.length ? `/${rest.join('/')}` : ''));
  }, [loading, user, slug, rest, router]);
  return <SessionLoading />;
}
