import { useCallback, useEffect, useState } from 'react';
import { describeError } from '../../disciplines/hooks/useDisciplinesList';
import { fetchCampSeason, saveCampSeason } from '../services/camp-api';
import type { CampSeason } from '../types/camp';
import { describeSeasonSaveError } from '../utils/camp-format';

export type CampSeasonState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; season: CampSeason };

export interface SeasonSaveState {
  saving: boolean;
  error?: string;
  saved: boolean;
}

/** Loads the season once per mount and saves it; `reload` retries a failed load. */
export function useCampSeason() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CampSeasonState>({ phase: 'loading' });
  const [save, setSave] = useState<SeasonSaveState>({ saving: false, saved: false });

  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: 'loading' });
    fetchCampSeason(controller.signal).then(
      (season) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', season });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeError(error) });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  const submit = useCallback(async (season: CampSeason) => {
    setSave({ saving: true, saved: false });
    try {
      const stored = await saveCampSeason(season);
      setState({ phase: 'ready', season: stored });
      setSave({ saving: false, saved: true });
    } catch (error) {
      setSave({ saving: false, saved: false, error: describeSeasonSaveError(error) });
    }
  }, []);

  return { state, save, reload, submit };
}
