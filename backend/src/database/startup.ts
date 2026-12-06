/**
 * Prepares PostgreSQL at server start. The database is required (every migrated store lives in it), so a database
 * that is down or a migration that fails stops the server: this throws one line, with the connection string (which
 * holds the password) removed wherever the driver quoted it.
 */
export async function prepareDatabase({
  migrate,
  log,
  connectionString,
}: {
  migrate: () => Promise<string[]>;
  log: (message: string) => void;
  connectionString: string;
}): Promise<void> {
  try {
    const applied = await migrate();
    if (applied.length > 0) log(`Applied ${applied.length} database migration(s)`);
  } catch (error) {
    throw new Error(`The server cannot start without PostgreSQL (${describe(error, connectionString)}). See docs/database.md.`);
  }
}

function describe(error: unknown, connectionString: string): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
  const message = error instanceof Error ? error.message : String(error);
  const text = [code, message].filter(Boolean).join(' ').split(connectionString).join('[redacted]');
  return text.replace(/\s+/g, ' ').slice(0, 300);
}
