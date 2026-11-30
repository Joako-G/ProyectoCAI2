import type { TrialClass } from './trial-class.types.js';

export interface TrialClassMutation<R> {
  trialClasses: TrialClass[];
  result: R;
}

export interface TrialClassRepository {
  // A missing file reads as no trial classes.
  list(): Promise<TrialClass[]>;
  // Runs read-check-write as one unit; throwing inside `change` aborts without writing.
  mutate<R>(change: (trialClasses: TrialClass[]) => TrialClassMutation<R>): Promise<R>;
}
