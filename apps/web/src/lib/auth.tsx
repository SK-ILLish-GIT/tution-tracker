'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api, ApiError, type ApiErrorBody } from './api';
import { PLATFORM_ZONE } from './dates';

export interface SessionUser {
  id: string;
  /** `person` is a student's profile with no tuition open (see /me). */
  role: 'admin' | 'teacher' | 'student' | 'person';
  /** The views this account can use. An admin who also teaches has both. */
  roles?: ('admin' | 'teacher' | 'student')[];
  email: string;
  fullName: string;
}

export interface SessionInstitute {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  status: 'active' | 'suspended';
  /** Who handles fees: the admin or the teachers. */
  feesHandledBy?: 'admin' | 'teacher';
}

export interface SessionResponse {
  accessToken: string;
  user: SessionUser;
  /** Null for a profile that is not inside any tuition. */
  institute: SessionInstitute | null;
  /** Set when a signup sent a request that now waits for the teacher. */
  pending?: { slug: string; name: string };
  /** Set when a student signed in without naming a tuition: all the tuitions this password opens. */
  tuitions?: { slug: string; name: string }[];
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
}

interface AuthState {
  loading: boolean;
  timeZone: string;
  user: SessionUser | null;
  institute: SessionInstitute | null;
  signIn(input: {
    slug?: string;
    as?: 'student' | 'institute';
    email: string;
    password: string;
  }): Promise<SessionResponse>;
  /** A student moves to another of their tuitions. */
  switchTuition(slug: string): Promise<SessionResponse>;
  /** An admin who also teaches moves between the Admin and Teacher views. */
  switchRole(role: 'admin' | 'teacher'): Promise<SessionResponse>;
  signUpStudent(input: Record<string, string | undefined>): Promise<SessionResponse>;
  /** A student's own profile, made before they belong to any tuition. */
  signUpProfile(input: Record<string, string | undefined>): Promise<SessionResponse>;
  signOut(): Promise<void>;
  /** Calls the API as the signed-in user, refreshing the access token once if it has expired. */
  request<T>(path: string, opts?: RequestOptions): Promise<T>;
  /** Saves an API response (a CSV export) to the user's computer. */
  download(path: string, filename: string): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

// Shared so React strict-mode double effects (and concurrent 401s) never use one rotating
// refresh token twice, which would revoke the session.
let inflightRefresh: Promise<SessionResponse | null> | null = null;
function refreshSession(): Promise<SessionResponse | null> {
  inflightRefresh ??= api<SessionResponse>('/auth/refresh', { method: 'POST', body: {} })
    .catch((err) => {
      if (!(err instanceof ApiError) || err.status !== 401) console.error(err);
      return null;
    })
    .finally(() => {
      setTimeout(() => (inflightRefresh = null), 0);
    });
  return inflightRefresh;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<SessionResponse | null>(null);
  const tokenRef = useRef<string | null>(null);

  const update = useCallback((s: SessionResponse | null) => {
    tokenRef.current = s?.accessToken ?? null;
    setSession(s);
    // A student opens the tuition they used last next time they sign in.
    if (s?.user.role === 'student' && s.institute) {
      try {
        localStorage.setItem('last-tuition', s.institute.slug);
      } catch {
        // Storage can be blocked; nothing depends on it.
      }
    }
  }, []);

  // Restore the session from the httpOnly refresh cookie on first load.
  useEffect(() => {
    let cancelled = false;
    refreshSession().then((s) => {
      if (cancelled) return;
      update(s);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [update]);

  const signIn = useCallback<AuthState['signIn']>(
    async (input) => {
      const s = await api<SessionResponse>('/auth/login', { body: input });
      update(s);
      return s;
    },
    [update],
  );

  const signUpStudent = useCallback<AuthState['signUpStudent']>(
    async (input) => {
      const s = await api<SessionResponse>('/auth/student-signup', { body: input });
      update(s);
      return s;
    },
    [update],
  );

  const signUpProfile = useCallback<AuthState['signUpProfile']>(
    async (input) => {
      const s = await api<SessionResponse>('/auth/signup-profile', { body: input });
      update(s);
      return s;
    },
    [update],
  );

  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => undefined);
    update(null);
  }, [update]);

  const request = useCallback(
    async <T,>(path: string, opts: RequestOptions = {}): Promise<T> => {
      try {
        return await api<T>(path, { ...opts, token: tokenRef.current });
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 401) throw err;
        const renewed = await refreshSession();
        if (!renewed) {
          update(null);
          throw err;
        }
        update(renewed);
        return api<T>(path, { ...opts, token: renewed.accessToken });
      }
    },
    [update],
  );

  const download = useCallback(
    async (path: string, filename: string): Promise<void> => {
      const fetchWith = (token: string | null) =>
        fetch(`/api/v1${path}`, {
          headers: token ? { authorization: `Bearer ${token}` } : {},
          credentials: 'same-origin',
        });
      let res = await fetchWith(tokenRef.current);
      if (res.status === 401) {
        const renewed = await refreshSession();
        if (!renewed) {
          update(null);
          throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in again');
        }
        update(renewed);
        res = await fetchWith(renewed.accessToken);
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
        throw new ApiError(
          res.status,
          body?.error.code ?? 'UNKNOWN',
          body?.error.message ?? 'The download failed',
        );
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    },
    [update],
  );

  const switchTuition = useCallback<AuthState['switchTuition']>(
    async (slug) => {
      const s = await request<SessionResponse>('/auth/switch', { body: { slug } });
      update(s);
      return s;
    },
    [request, update],
  );

  const switchRole = useCallback<AuthState['switchRole']>(
    async (role) => {
      const s = await request<SessionResponse>('/auth/role', { body: { role } });
      update(s);
      return s;
    },
    [request, update],
  );

  const value = useMemo<AuthState>(
    () => ({
      loading,
      user: session?.user ?? null,
      institute: session?.institute ?? null,
      timeZone: session?.institute?.timezone ?? PLATFORM_ZONE,
      signIn,
      switchTuition,
      switchRole,
      signUpStudent,
      signUpProfile,
      signOut,
      request,
      download,
    }),
    [
      loading,
      session,
      signIn,
      switchTuition,
      switchRole,
      signUpStudent,
      signUpProfile,
      signOut,
      request,
      download,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
