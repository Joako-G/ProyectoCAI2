import { describeRepositoryContract } from '../helpers/postgres.js';
import { createPgTrialClassRepository } from '../../src/modules/trialclasses/pg-trial-class.repository.js';
import { trialClassContract } from '../trialclasses/trial-class.contract.js';

describeRepositoryContract('pg trial classes', (pool) => createPgTrialClassRepository(pool), trialClassContract);
