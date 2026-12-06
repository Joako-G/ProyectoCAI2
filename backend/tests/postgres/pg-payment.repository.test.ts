import { describeRepositoryContract } from '../helpers/postgres.js';
import { createPgPaymentRepository } from '../../src/modules/payments/pg-payment.repository.js';
import { paymentContract } from '../payments/payment.contract.js';

describeRepositoryContract('pg payments', (pool) => createPgPaymentRepository(pool), paymentContract);
