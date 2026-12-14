import { describe, expect, it } from 'vitest';
import { createPublicCheckLimiter, PUBLIC_CHECK_LOCK_MS, PUBLIC_CHECK_MAX_UNKNOWN } from '../../src/modules/access/public-check-limiter.js';

function setup() {
  let at = 1_000_000;
  const limiter = createPublicCheckLimiter({ now: () => at });
  return { limiter, advance: (ms: number) => (at += ms) };
}

/** Runs the lookups of a person who keeps typing unknown DNIs. */
function missMany(limiter: ReturnType<typeof createPublicCheckLimiter>, key: string, times: number) {
  for (let index = 0; index < times; index += 1) expect(limiter.begin(key)).toBe(0);
}

describe('public check limiter', () => {
  it('uses the documented numbers: 5 unknown DNIs, then a 60 second lock', () => {
    expect(PUBLIC_CHECK_MAX_UNKNOWN).toBe(5);
    expect(PUBLIC_CHECK_LOCK_MS).toBe(60_000);
  });

  it('allows five unknown lookups in a row and locks the sixth', () => {
    const { limiter } = setup();
    missMany(limiter, 'a', 5);
    expect(limiter.begin('a')).toBe(PUBLIC_CHECK_LOCK_MS);
  });

  it('reports the time that is left of the lock', () => {
    const { limiter, advance } = setup();
    missMany(limiter, 'a', 5);
    advance(20_000);
    expect(limiter.begin('a')).toBe(40_000);
  });

  it('opens again once the window is over, from zero', () => {
    const { limiter, advance } = setup();
    missMany(limiter, 'a', 5);
    advance(PUBLIC_CHECK_LOCK_MS);
    missMany(limiter, 'a', 4);
    expect(limiter.begin('a')).toBe(0);
    expect(limiter.begin('a')).toBeGreaterThan(0);
  });

  it('starts again after a lookup that found a member', () => {
    const { limiter } = setup();
    missMany(limiter, 'a', 4);
    limiter.found('a');
    missMany(limiter, 'a', 5);
    expect(limiter.begin('a')).toBeGreaterThan(0);
  });

  it('counts each key apart, so one session never locks another', () => {
    const { limiter } = setup();
    missMany(limiter, 'a', 5);
    expect(limiter.begin('a')).toBeGreaterThan(0);
    expect(limiter.begin('b')).toBe(0);
  });

  it('does not count a lookup that failed for a reason of ours', () => {
    const { limiter } = setup();
    missMany(limiter, 'a', 4);
    expect(limiter.begin('a')).toBe(0);
    limiter.refund('a');
    expect(limiter.begin('a')).toBe(0);
  });

  it('counts parallel attempts at once, so a burst cannot get past the limit', () => {
    const { limiter } = setup();
    const answers = Array.from({ length: 20 }, () => limiter.begin('a'));
    expect(answers.filter((answer) => answer === 0)).toHaveLength(5);
  });
});
