import { describe, expect, it } from 'vitest';
import { createReceiptSeries, highestReceiptNumberOf } from '../../src/shared/receipt-series.js';

describe('highestReceiptNumberOf', () => {
  it('reads the highest number, 0 for an empty list', async () => {
    expect(await highestReceiptNumberOf(async () => [])()).toBe(0);
    expect(await highestReceiptNumberOf(async () => [{ receiptNumber: 3 }, { receiptNumber: 9 }, { receiptNumber: 4 }])()).toBe(9);
  });
});

describe('receipt series', () => {
  it('takes the highest number over every source', async () => {
    const series = createReceiptSeries([async () => 4, async () => 11, async () => 0]);
    expect(await series.highest()).toBe(11);
    expect(await createReceiptSeries([]).highest()).toBe(0);
  });

  it('runs exclusive work one at a time, in call order', async () => {
    const series = createReceiptSeries([]);
    const events: string[] = [];
    const task = (name: string, ms: number) => series.exclusive(async () => {
      events.push(`start ${name}`);
      await new Promise((resolve) => setTimeout(resolve, ms));
      events.push(`end ${name}`);
      return name;
    });

    expect(await Promise.all([task('a', 20), task('b', 1), task('c', 5)])).toEqual(['a', 'b', 'c']);
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });

  it('passes the failure to its caller and still lets the next work run', async () => {
    const series = createReceiptSeries([]);
    await expect(series.exclusive(async () => { throw new Error('disk full'); })).rejects.toThrow('disk full');
    expect(await series.exclusive(async () => 'next')).toBe('next');
  });
});
