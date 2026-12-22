import { createServerClient, type SetAllCookies } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';
import { supabaseKey, supabaseUrl } from './config';

export async function updateSession(request: NextRequest) {
  // Tuitioni's Fastify sessions are independent of Supabase Auth.
  if (
    !supabaseUrl ||
    !supabaseKey ||
    !request.cookies.getAll().some(({ name }) => name.startsWith('sb-'))
  ) {
    return NextResponse.next();
  }

  const writes: Parameters<SetAllCookies>[0] = [];
  const headers = new Headers();
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, cacheHeaders) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        writes.push(...cookiesToSet);
        for (const [name, value] of Object.entries(cacheHeaders)) headers.set(name, value);
      },
    },
  });

  // The SSR client is lazy: getClaims triggers refresh before Server Components read cookies.
  await supabase.auth.getClaims();
  const response = NextResponse.next({ request, headers });
  for (const { name, value, options } of writes) response.cookies.set(name, value, options);
  return response;
}
