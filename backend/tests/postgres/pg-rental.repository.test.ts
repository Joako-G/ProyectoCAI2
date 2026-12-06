import { describeRepositoryContract } from '../helpers/postgres.js';
import { createPgRentalRepository } from '../../src/modules/rentals/pg-rental.repository.js';
import { rentalContract } from '../rentals/rental.contract.js';

describeRepositoryContract('pg rentals', (pool) => createPgRentalRepository(pool), rentalContract);
