import { defineConfig } from 'vitest/config';

// The local Docker test database (public development credentials, see docs/database.md). Set TEST_DATABASE_URL to use
// another one, or to an empty string to run without PostgreSQL (the suites that need it then fail with a clear message).
const localTestDatabase = 'postgres://club:club_dev_password@127.0.0.1:5432/club_socios_test';

export default defineConfig({
  test: {
    env: { TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? localTestDatabase },
  },
});
