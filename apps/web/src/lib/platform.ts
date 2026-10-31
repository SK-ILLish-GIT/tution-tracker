'use client';

import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { api, ApiError } from './api';

// The super-admin signs in separately from teachers and students, and holds an 8-hour token
// for this browser tab only.
const KEY = 'platformToken';

export function platformToken(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearPlatformToken(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear if storage is blocked.
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
}

/** Calls a /platform API as the super-admin, and sends them to sign in again if the token is gone. */
export function usePlatformRequest() {
  const router = useRouter();
  return useCallback(
    async <T>(path: string, opts: RequestOptions = {}): Promise<T> => {
      const token = platformToken();
      if (!token) {
        router.replace('/platform/login');
        throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in');
      }
      try {
        return await api<T>(path, { ...opts, token });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          clearPlatformToken();
          router.replace('/platform/login');
        }
        throw err;
      }
    },
    [router],
  );
}
