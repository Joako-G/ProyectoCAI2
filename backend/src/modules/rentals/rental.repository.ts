import type { RentalData } from './rental.types.js';

export interface RentalMutation<R> {
  data: RentalData;
  result: R;
}

export interface RentalRepository {
  // A missing file reads as an empty store.
  read(): Promise<RentalData>;
  // Runs read-check-write as one unit; throwing inside `change` aborts without writing.
  mutate<R>(change: (data: RentalData) => RentalMutation<R>): Promise<R>;
}
