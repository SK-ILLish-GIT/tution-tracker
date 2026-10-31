/**
 * Counts attempts per key over a rolling window and says no once the limit is reached.
 *
 * `attempt()` counts the attempt and decides in one synchronous step, before any await. That is what
 * makes it safe against a burst of parallel requests: if the check and the count were separated by
 * a database call, a thousand simultaneous guesses could all pass the check first.
 *
 * It lives in this process's memory, so it resets on restart and each instance counts for itself.
 * That is enough for a single API instance; move the counters to the database before running several.
 */
export class AttemptThrottle {
  private readonly entries = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Counts one attempt for `key`. False means the limit is already used up: refuse. */
  attempt(key: string): boolean {
    const now = Date.now();
    this.prune(now);
    const e = this.entries.get(key);
    if (!e) {
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (e.count >= this.max) return false;
    e.count += 1;
    return true;
  }

  /** Gives back one attempt, for a request that was counted up front but turned out to be fine. */
  release(key: string): void {
    const e = this.entries.get(key);
    if (!e) return;
    e.count -= 1;
    if (e.count <= 0) this.entries.delete(key);
  }

  /** Forgets a key, for example after a successful sign-in. */
  clear(key: string): void {
    this.entries.delete(key);
  }

  // Expired entries are dropped now and then so the map cannot grow without bound.
  private prune(now: number): void {
    if (this.entries.size < 1000) return;
    for (const [k, v] of this.entries) if (v.resetAt <= now) this.entries.delete(k);
  }
}

/** Wrong sign-ins for one workspace and email, so a password cannot be guessed from many IPs. */
export const signInThrottle = new AttemptThrottle(20, 15 * 60 * 1000);
