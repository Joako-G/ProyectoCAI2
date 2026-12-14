import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../members/services/members-api';
import type { AccessCheck } from '../types/access';
import { useDniEntry } from './useDniEntry';

const checkAccess = vi.hoisted(() => vi.fn());
vi.mock('../services/access-api', () => ({ checkAccess }));

const found: AccessCheck = { result: 'green', reason: 'up_to_date', member: { memberNumber: '0101', name: 'Lucía Prueba', unpaidPeriodCount: 0 } };
const missing: AccessCheck = { result: 'red', reason: 'not_found' };

const onAttempt = vi.fn();
const onAnswer = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  checkAccess.mockReset();
  checkAccess.mockResolvedValue(found);
  onAttempt.mockReset();
  onAnswer.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const view = renderHook(() => useDniEntry({ onAttempt, onAnswer }));
  const type = (digits: string) => act(() => [...digits].forEach((digit) => view.result.current.press(digit)));
  const open = () => act(() => view.result.current.start());
  const submit = () => act(async () => view.result.current.submit());
  const keyDown = (key: string, target: EventTarget = window) => act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  return { ...view, type, open, submit, keyDown };
}

describe('useDniEntry typing', () => {
  it('counts the digits typed and keeps no more than eight', () => {
    const { result, open, type } = setup();
    open();
    type('3011122299');
    expect(result.current.count).toBe(8);
  });

  it('ignores anything that is not a digit', () => {
    const { result, open, type } = setup();
    open();
    type('30a.1');
    expect(result.current.count).toBe(3);
  });

  it('erases the last digit and clears all', () => {
    const { result, open, type } = setup();
    open();
    type('301');
    act(() => result.current.backspace());
    expect(result.current.count).toBe(2);
    act(() => result.current.clear());
    expect(result.current.count).toBe(0);
  });

  it('enables the submit only with 7 or 8 digits', () => {
    const { result, open, type } = setup();
    open();
    type('301112');
    expect(result.current.canSubmit).toBe(false);
    type('2');
    expect(result.current.canSubmit).toBe(true);
    type('2');
    expect(result.current.canSubmit).toBe(true);
    act(() => result.current.backspace());
    act(() => result.current.backspace());
    expect(result.current.canSubmit).toBe(false);
  });

  it('does not submit fewer than 7 digits', async () => {
    const { open, type, submit } = setup();
    open();
    type('301112');
    await submit();
    expect(checkAccess).not.toHaveBeenCalled();
  });

  it('takes no key while it is closed', () => {
    const { result, type } = setup();
    type('301');
    expect(result.current.count).toBe(0);
  });
});

describe('useDniEntry physical keyboard', () => {
  it('types with the digit keys, erases with Backspace, sends with Enter and leaves with Escape', async () => {
    const { result, open, keyDown } = setup();
    open();
    for (const key of '3011122') keyDown(key);
    expect(result.current.count).toBe(7);
    keyDown('Backspace');
    expect(result.current.count).toBe(6);
    keyDown('2');
    keyDown('Enter');
    await act(async () => undefined);
    expect(checkAccess).toHaveBeenCalledWith('3011122', expect.any(AbortSignal), 'public-screen');
    open();
    keyDown('Escape');
    expect(result.current.open).toBe(false);
  });

  it('ignores letters and shortcuts', () => {
    const { result, open, keyDown } = setup();
    open();
    keyDown('a');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', ctrlKey: true })));
    expect(result.current.count).toBe(0);
  });

  it('lets a focused button handle Enter by itself, so one press never sends twice', async () => {
    const { open, type, keyDown } = setup();
    open();
    type('30111222');
    const button = document.createElement('button');
    document.body.append(button);
    keyDown('Enter', button);
    await act(async () => undefined);
    expect(checkAccess).not.toHaveBeenCalled();
    button.remove();
  });

  it('stops listening once closed', () => {
    const { result, open, keyDown } = setup();
    open();
    keyDown('Escape');
    keyDown('5');
    expect(result.current.count).toBe(0);
  });
});

describe('useDniEntry submit', () => {
  it('sends the typed DNI with the public screen marker, then drops it and closes', async () => {
    const { result, open, type, submit } = setup();
    open();
    type('30111222');
    await submit();
    expect(checkAccess).toHaveBeenCalledTimes(1);
    expect(checkAccess).toHaveBeenCalledWith('30111222', expect.any(AbortSignal), 'public-screen');
    expect(onAttempt).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(found);
    expect(result.current.open).toBe(false);
    expect(result.current.count).toBe(0);
    expect(result.current.submitting).toBe(false);
  });

  it('empties the value as soon as it is sent, before the answer', async () => {
    let answer: (check: AccessCheck) => void = () => undefined;
    checkAccess.mockReturnValue(new Promise<AccessCheck>((resolve) => (answer = resolve)));
    const { result, open, type, submit } = setup();
    open();
    type('30111222');
    await submit();
    expect(result.current.submitting).toBe(true);
    expect(result.current.count).toBe(0);
    // A second send while waiting does nothing.
    await submit();
    expect(checkAccess).toHaveBeenCalledTimes(1);
    await act(async () => answer(found));
    expect(result.current.open).toBe(false);
  });

  it('shows a clear message on a network failure and keeps nothing typed', async () => {
    checkAccess.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result, open, type, submit } = setup();
    open();
    type('30111222');
    await submit();
    expect(result.current.error).toBe('No hay conexión con el sistema. Consultá en secretaría.');
    expect(result.current.error).not.toContain('30111222');
    expect(result.current.count).toBe(0);
    expect(result.current.open).toBe(true);
    expect(onAnswer).not.toHaveBeenCalled();
    type('3');
    expect(result.current.error).toBeUndefined();
  });

  it('says so on a server error and on a refused number', async () => {
    checkAccess.mockRejectedValueOnce(new ApiError(500, 'internal_error', 'Unexpected error'));
    const { result, open, type, submit } = setup();
    open();
    type('30111222');
    await submit();
    expect(result.current.error).toBe('No pudimos controlar tu DNI. Probá de nuevo o consultá en secretaría.');
    checkAccess.mockRejectedValueOnce(new ApiError(400, 'validation_error', 'DNI must have 7 or 8 digits'));
    type('30111222');
    await submit();
    expect(result.current.error).toBe('Revisá el número: tiene 7 u 8 dígitos.');
  });
});

describe('useDniEntry cancel and inactivity', () => {
  it('drops what was typed when it is cancelled', () => {
    const { result, open, type } = setup();
    open();
    type('3011');
    act(() => result.current.close());
    expect(result.current.open).toBe(false);
    expect(result.current.count).toBe(0);
    open();
    expect(result.current.count).toBe(0);
  });

  it('goes back to the welcome after 30 seconds without a key', () => {
    const { result, open, type } = setup();
    open();
    type('3011');
    act(() => void vi.advanceTimersByTime(29_999));
    expect(result.current.open).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current.open).toBe(false);
    expect(result.current.count).toBe(0);
  });

  it('restarts the 30 seconds with every key', () => {
    const { result, open, type } = setup();
    open();
    act(() => void vi.advanceTimersByTime(20_000));
    type('3');
    act(() => void vi.advanceTimersByTime(20_000));
    expect(result.current.open).toBe(true);
    act(() => void vi.advanceTimersByTime(10_000));
    expect(result.current.open).toBe(false);
  });

  it('is not interrupted by the inactivity timer while it waits for the answer', async () => {
    checkAccess.mockReturnValue(new Promise(() => undefined));
    const { result, open, type, submit } = setup();
    open();
    type('30111222');
    await submit();
    act(() => void vi.advanceTimersByTime(60_000));
    expect(result.current.submitting).toBe(true);
  });

  it('dismiss closes an idle keypad but not one that is sending its own check', async () => {
    const { result, open, type, submit } = setup();
    open();
    act(() => result.current.dismiss());
    expect(result.current.open).toBe(false);
    checkAccess.mockReturnValue(new Promise(() => undefined));
    open();
    type('30111222');
    await submit();
    act(() => result.current.dismiss());
    expect(result.current.open).toBe(true);
    act(() => result.current.close());
    expect(result.current.open).toBe(false);
  });
});

describe('useDniEntry lockout', () => {
  async function missFive(view: ReturnType<typeof setup>) {
    checkAccess.mockResolvedValue(missing);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      view.open();
      view.type('30111222');
      await view.submit();
    }
  }

  it('locks for 60 seconds after five unknown DNIs in a row, then opens again', async () => {
    const view = setup();
    await missFive(view);
    expect(view.result.current.locked).toBe(true);
    view.open();
    view.type('30111222');
    expect(view.result.current.count).toBe(0);
    expect(view.result.current.canSubmit).toBe(false);
    act(() => void vi.advanceTimersByTime(59_999));
    expect(view.result.current.locked).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(view.result.current.locked).toBe(false);
    // The 60 seconds also ran out the inactivity time of the open keypad: it is opened again.
    view.open();
    view.type('30111222');
    expect(view.result.current.count).toBe(8);
  });

  it('keeps the lock when the keypad is cancelled and opened again', async () => {
    const view = setup();
    await missFive(view);
    act(() => view.result.current.close());
    view.open();
    expect(view.result.current.locked).toBe(true);
  });

  it('does not lock when a member is found in between', async () => {
    const view = setup();
    checkAccess.mockResolvedValue(missing);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      view.open();
      view.type('30111222');
      await view.submit();
    }
    checkAccess.mockResolvedValue(found);
    view.open();
    view.type('30111222');
    await view.submit();
    checkAccess.mockResolvedValue(missing);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      view.open();
      view.type('30111222');
      await view.submit();
    }
    expect(view.result.current.locked).toBe(false);
  });

  it('locks at once when the server says so with a 429', async () => {
    checkAccess.mockRejectedValue(new ApiError(429, 'too_many_attempts', 'Too many attempts from the public screen'));
    const { result, open, type, submit } = setup();
    open();
    type('30111222');
    await submit();
    expect(result.current.locked).toBe(true);
    expect(result.current.error).toBeUndefined();
    expect(result.current.count).toBe(0);
  });
});
