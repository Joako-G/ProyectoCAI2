import { NotFoundError, ValidationError } from '../../shared/errors.js';
import type { HistoryRepository, HistorySearchQuery } from './history.repository.js';
import type { HistoryMonth, HistoryMonthRows, HistorySearchResult } from './history.types.js';

/** A search returns at most this many rows; more matches are reported as `truncated`. */
export const MAX_SEARCH_RESULTS = 200;
const MIN_SEARCH_LENGTH = 2;
const PERIOD = /^\d{4}-\d{2}$/;

export interface HistoryServiceDeps {
  repository: HistoryRepository;
}

// A DNI is often typed with dots or spaces ("12.345.678"); those are not part of the number.
function searchQuery(text: string): HistorySearchQuery {
  const digits = text.replace(/[.\s]/g, '');
  return /^\d+$/.test(digits) ? { kind: 'digits', digits } : { kind: 'name', text };
}

/** The read-only historical lookup (RF-28). There is nothing to write here: the import command is the only writer. */
export function createHistoryService({ repository }: HistoryServiceDeps) {
  return {
    months(): Promise<HistoryMonth[]> {
      return repository.listMonths();
    },

    async month(period: string): Promise<HistoryMonthRows> {
      if (!PERIOD.test(period)) throw new ValidationError({ period: 'Must be a month as YYYY-MM' });
      const found = await repository.getMonth(period);
      if (!found) throw new NotFoundError('Month not found');
      return found;
    },

    /** Name, DNI or receipt number across every month, in workbook order. */
    async search(text: string | undefined): Promise<HistorySearchResult> {
      const trimmed = (text ?? '').trim();
      if (trimmed.length < MIN_SEARCH_LENGTH) throw new ValidationError({ q: `Type at least ${MIN_SEARCH_LENGTH} characters` });
      const hits = await repository.search(searchQuery(trimmed), MAX_SEARCH_RESULTS + 1);
      return { results: hits.slice(0, MAX_SEARCH_RESULTS), truncated: hits.length > MAX_SEARCH_RESULTS };
    },
  };
}

export type HistoryService = ReturnType<typeof createHistoryService>;
