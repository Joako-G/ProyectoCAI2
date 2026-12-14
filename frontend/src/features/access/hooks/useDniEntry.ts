import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../members/services/members-api';
import { checkAccess } from '../services/access-api';
import type { AccessCheck } from '../types/access';
import {
  DNI_ENTRY_INACTIVITY_MS,
  DNI_ENTRY_LOCK_MS,
  DNI_ENTRY_MAX_UNKNOWN,
  PUBLIC_SCREEN_SOURCE,
  appendDigit,
  describeDniEntryError,
  isSubmittableDni,
} from '../utils/dni-entry';

export interface DniEntryOptions {
  /** A check is about to be sent. */
  onAttempt: () => void;
  /** The server answered; the greeting stream usually delivers the same result. */
  onAnswer: (check: AccessCheck) => void;
  inactivityMs?: number;
  lockMs?: number;
  maxUnknown?: number;
}

/**
 * The masked DNI entry of the public screen. The typed digits live in a ref only: they are never state, never a prop
 * and never reach the DOM, so the screen can show nothing but how many were typed. They are dropped when the check is
 * sent, on cancel, on an answer, on an error, when the keypad locks and after `inactivityMs` without a key.
 */
export function useDniEntry({ onAttempt, onAnswer, inactivityMs = DNI_ENTRY_INACTIVITY_MS, lockMs = DNI_ENTRY_LOCK_MS, maxUnknown = DNI_ENTRY_MAX_UNKNOWN }: DniEntryOptions) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [locked, setLocked] = useState(false);

  const value = useRef('');
  const openRef = useRef(false);
  const submittingRef = useRef(false);
  const lockedRef = useRef(false);
  const unknownStreak = useRef(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lockTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const controller = useRef<AbortController | null>(null);
  const settings = useRef({ onAttempt, onAnswer, inactivityMs, lockMs, maxUnknown });
  settings.current = { onAttempt, onAnswer, inactivityMs, lockMs, maxUnknown };

  const wipe = useCallback(() => {
    value.current = '';
    setCount(0);
  }, []);

  /** Closes the keypad and drops everything typed; a request that is still running is abandoned. */
  const close = useCallback(() => {
    clearTimeout(idleTimer.current);
    controller.current?.abort();
    openRef.current = false;
    submittingRef.current = false;
    value.current = '';
    setCount(0);
    setOpen(false);
    setSubmitting(false);
    setError(undefined);
  }, []);

  /** Another result or check took over the screen: the keypad goes away, unless its own check is the one running. */
  const dismiss = useCallback(() => {
    if (openRef.current && !submittingRef.current) close();
  }, [close]);

  const arm = useCallback(() => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(close, settings.current.inactivityMs);
  }, [close]);

  const lock = useCallback(() => {
    lockedRef.current = true;
    setLocked(true);
    wipe();
    clearTimeout(lockTimer.current);
    lockTimer.current = setTimeout(() => {
      lockedRef.current = false;
      unknownStreak.current = 0;
      setLocked(false);
    }, settings.current.lockMs);
  }, [wipe]);

  const start = useCallback(() => {
    if (openRef.current) return;
    openRef.current = true;
    value.current = '';
    setCount(0);
    setError(undefined);
    setOpen(true);
    arm();
  }, [arm]);

  const busy = () => !openRef.current || submittingRef.current || lockedRef.current;

  const press = useCallback(
    (key: string) => {
      if (busy()) return;
      arm();
      const next = appendDigit(value.current, key);
      if (next === value.current) return;
      value.current = next;
      setCount(next.length);
      setError(undefined);
    },
    [arm],
  );

  const backspace = useCallback(() => {
    if (busy()) return;
    arm();
    value.current = value.current.slice(0, -1);
    setCount(value.current.length);
    setError(undefined);
  }, [arm]);

  const clear = useCallback(() => {
    if (busy()) return;
    arm();
    wipe();
    setError(undefined);
  }, [arm, wipe]);

  const submit = useCallback(async () => {
    if (busy() || !isSubmittableDni(value.current)) return;
    const dni = value.current;
    wipe();
    clearTimeout(idleTimer.current);
    submittingRef.current = true;
    setSubmitting(true);
    setError(undefined);
    settings.current.onAttempt();
    const current = new AbortController();
    controller.current = current;
    try {
      const check = await checkAccess(dni, current.signal, PUBLIC_SCREEN_SOURCE);
      if (current.signal.aborted) return;
      unknownStreak.current = check.reason === 'not_found' ? unknownStreak.current + 1 : 0;
      if (unknownStreak.current >= settings.current.maxUnknown) lock();
      close();
      settings.current.onAnswer(check);
    } catch (failure: unknown) {
      if (current.signal.aborted) return;
      submittingRef.current = false;
      setSubmitting(false);
      if (failure instanceof ApiError && failure.status === 429) lock();
      else setError(describeDniEntryError(failure));
      arm();
    }
  }, [arm, close, lock, wipe]);

  // The physical keyboard works like the keypad. There is no text field, so nothing can autofill or reveal the value.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        press(event.key);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        backspace();
      } else if (event.key === 'Enter') {
        // A focused button already acts on Enter by itself.
        if (event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        void submit();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, press, backspace, submit, close]);

  useEffect(
    () => () => {
      clearTimeout(idleTimer.current);
      clearTimeout(lockTimer.current);
      controller.current?.abort();
      value.current = '';
    },
    [],
  );

  return { open, count, submitting, error, locked, canSubmit: count >= 7 && !locked, start, press, backspace, clear, submit: () => void submit(), close, dismiss };
}

export type DniEntry = ReturnType<typeof useDniEntry>;
