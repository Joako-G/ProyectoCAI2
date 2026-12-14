import { describe, expect, it } from 'vitest';
import { parseDniCheckEvent } from './dni-check-event';

describe('parseDniCheckEvent', () => {
  it('reads a start and an end', () => {
    expect(parseDniCheckEvent('{"type":"start"}')).toBe('start');
    expect(parseDniCheckEvent('{"type":"end"}')).toBe('end');
  });

  it('ignores anything that is not exactly the contract, including a stray DNI', () => {
    expect(parseDniCheckEvent('not json')).toBeUndefined();
    expect(parseDniCheckEvent('null')).toBeUndefined();
    expect(parseDniCheckEvent('"start"')).toBeUndefined();
    expect(parseDniCheckEvent('{"type":"other"}')).toBeUndefined();
    expect(parseDniCheckEvent('{}')).toBeUndefined();
  });
});
