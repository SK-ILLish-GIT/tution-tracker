import { createHash } from 'node:crypto';

type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  text(): Promise<string>;
}>;

/**
 * Has this password appeared in a known data breach? Uses the Pwned Passwords range API, which only
 * ever receives the first 5 characters of the password's SHA-1, never the password itself.
 *
 * Fails open: if the lookup is slow or unavailable, the password is allowed, because a signup should
 * not break when a third party is down. Length and common-password rules still apply.
 */
export async function isBreachedPassword(
  password: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs = 2500,
): Promise<boolean> {
  const sha1 = createHash('sha1').update(password).digest('hex').toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'Add-Padding': 'true' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return false;
    return (await res.text()).split(/\r?\n/).some((line) => {
      const [hash, count] = line.split(':');
      // Padding entries have a count of 0 and are not real matches.
      return hash === suffix && Number(count) > 0;
    });
  } catch {
    return false;
  }
}
