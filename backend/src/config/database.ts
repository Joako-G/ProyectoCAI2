/** The PostgreSQL connection string, or undefined when `DATABASE_URL` is unset or blank. */
export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.DATABASE_URL?.trim() || undefined;
}

/** The connection string the server needs. PostgreSQL is required: a missing value is one clear line that says how to set it. */
export function requireDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = databaseUrl(env);
  if (!url) {
    throw new Error('DATABASE_URL is not set: PostgreSQL is required. Start it with `docker compose up -d` and set DATABASE_URL as described in docs/database.md.');
  }
  return url;
}
