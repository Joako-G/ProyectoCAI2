/** How many consecutive unknown-DNI lookups from the public screen are allowed before it locks. */
export const PUBLIC_CHECK_MAX_UNKNOWN = 5;
/** How long the public screen stays locked after that, in milliseconds. */
export const PUBLIC_CHECK_LOCK_MS = 60_000;
/** An idle key (no lookup for this long) is forgotten, so the map cannot grow without bound. */
const PUBLIC_CHECK_FORGET_MS = 10 * 60_000;
const PRUNE_ABOVE_KEYS = 500;

interface Entry {
  /** Lookups that have not (yet) found a member since the last reset; an attempt counts while it is in flight. */
  failures: number;
  lockedUntil: number;
  touchedAt: number;
}

export interface PublicCheckLimiter {
  /**
   * Called before a lookup from the public screen. Returns 0 when it may run, else the milliseconds left of the lock.
   * The attempt is counted at once, so a burst of parallel requests cannot slip past the limit while the first is in flight.
   */
  begin(key: string): number;
  /** The lookup identified a member: the streak of unknown DNIs ends. */
  found(key: string): void;
  /** The lookup failed for a reason of ours (not the typed DNI): it does not count against the person. */
  refund(key: string): void;
}

/**
 * Slows down guessing at the public screen, where anyone can type a DNI and learn a name. It is enforced on the
 * server and kept in memory (a restart forgives everyone, which is acceptable for a 60 s lock). Staff checks never use it.
 */
export function createPublicCheckLimiter({
  maxUnknown = PUBLIC_CHECK_MAX_UNKNOWN,
  lockMs = PUBLIC_CHECK_LOCK_MS,
  now = () => Date.now(),
}: { maxUnknown?: number; lockMs?: number; now?: () => number } = {}): PublicCheckLimiter {
  const entries = new Map<string, Entry>();

  function prune(at: number) {
    if (entries.size <= PRUNE_ABOVE_KEYS) return;
    for (const [key, entry] of entries) if (entry.lockedUntil <= at && at - entry.touchedAt > PUBLIC_CHECK_FORGET_MS) entries.delete(key);
  }

  return {
    begin(key) {
      const at = now();
      prune(at);
      const entry = entries.get(key) ?? { failures: 0, lockedUntil: 0, touchedAt: at };
      if (entry.lockedUntil > at) return entry.lockedUntil - at;
      // The lock ran out: the person starts again from zero.
      if (entry.lockedUntil > 0) entry.failures = 0;
      entry.lockedUntil = 0;
      entry.failures += 1;
      entry.touchedAt = at;
      if (entry.failures >= maxUnknown) entry.lockedUntil = at + lockMs;
      entries.set(key, entry);
      return 0;
    },
    found(key) {
      entries.delete(key);
    },
    refund(key) {
      const entry = entries.get(key);
      if (!entry) return;
      // Refunding the attempt that just caused the lock lifts it too; an older lock is left alone.
      if (entry.lockedUntil > now() && entry.failures === maxUnknown) entry.lockedUntil = 0;
      entry.failures = Math.max(0, entry.failures - 1);
    },
  };
}
