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
  retryAt: number | null;
  retrySession(): void;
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

// Only a refresh 401 means signed out. Retry the refresh, never a failed business write.
async function refreshSession(signal: AbortSignal): Promise<SessionResponse | null> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      const session = await api<SessionResponse>('/auth/refresh', {
        method: 'POST',
        body: {},
        signal,
      });
      if (!session?.accessToken || !session.user) throw new Error('Incomplete session response');
      return session;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      if (signal.aborted || attempt >= 2) throw err;
      if (err instanceof ApiError && err.status !== 429 && err.status < 500) throw err;
      const delay =
        err instanceof ApiError && err.retryAt ? err.retryAt - Date.now() : 500 * 2 ** attempt;
      // For longer limits show a countdown instead of leaving the user on a spinner.
      if (delay > 2000) throw err;
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, delay)));
    }
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [session, setSession] = useState<SessionResponse | null>(null);
  const tokenRef = useRef<string | null>(null);
  const pending = useRef<{
    controller: AbortController;
    result: Promise<SessionResponse | null>;
  } | null>(null);

  const update = useCallback((s: SessionResponse | null) => {
    // A new sign-in or explicit sign-out supersedes any scheduled refresh retry.
    pending.current?.controller.abort();
    pending.current = null;
    tokenRef.current = s?.accessToken ?? null;
    setSession(s);
    setRetryAt(null);
    setLoading(false);
    // A student opens the tuition they used last next time they sign in.
    if (s?.user.role === 'student' && s.institute) {
      try {
        localStorage.setItem('last-tuition', s.institute.slug);
      } catch {
        // Storage can be blocked; nothing depends on it.
      }
    }
  }, []);

  // Strict-mode effects, concurrent 401s and downloads share one rotating-cookie operation.
  const renew = useCallback(() => {
    if (pending.current) return pending.current.result;
    const controller = new AbortController();
    const result = refreshSession(controller.signal)
      .then((s) => {
        controller.signal.throwIfAborted();
        pending.current = null;
        update(s);
        return s;
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          // Keep the last known session. Pause protected pages and background polling
          // until the user retries, instead of redirecting them to sign-in.
          setLoading(true);
          setRetryAt(err instanceof ApiError ? (err.retryAt ?? 0) : 0);
        }
        throw err;
      });
    pending.current = { controller, result };
    return result;
  }, [update]);

  const retrySession = useCallback(() => {
    if (retryAt === null || Date.now() < retryAt) return;
    pending.current = null;
    setRetryAt(null);
    void renew().catch(() => {}); // Recovery UI handles temporary failures.
  }, [renew, retryAt]);

  useEffect(() => {
    void renew().catch(() => {}); // Restore from the httpOnly cookie on first load.
  }, [renew]);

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
    pending.current?.controller.abort();
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => undefined);
    update(null);
  }, [update]);

  const request = useCallback(
    async <T,>(path: string, opts: RequestOptions = {}): Promise<T> => {
      try {
        return await api<T>(path, { ...opts, token: tokenRef.current });
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 401) throw err;
        const renewed = await renew();
        if (!renewed) throw err;
        return api<T>(path, { ...opts, token: renewed.accessToken });
      }
    },
    [renew],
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
        const renewed = await renew();
        if (!renewed) {
          throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in again');
        }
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
    [renew],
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
      retryAt,
      retrySession,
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
      retryAt,
      retrySession,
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
