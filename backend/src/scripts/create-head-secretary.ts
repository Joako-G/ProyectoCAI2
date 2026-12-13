import { createInterface } from 'node:readline/promises';
import { databaseUrl } from '../config/database.js';
import { runMigrations } from '../database/migrate.js';
import { createPool } from '../database/pool.js';
import { createFirstHeadSecretary, editHiddenInput, type HeadSecretaryFailure } from '../modules/users/head-secretary.setup.js';
import { createPgUserRepository } from '../modules/users/pg-user.repository.js';
import { hasActiveHeadSecretary } from '../modules/users/user.service.js';

// Creates the first head secretary of an installation. It asks for the name, the email and the password (typed twice,
// hidden) and never takes any of them from an argument, an environment variable or a file, and never prints the password.
// Usage: pnpm --filter @club-socios/backend create-head-secretary
const ATTEMPTS = 3;

const PROBLEMS: Record<HeadSecretaryFailure, string> = {
  'invalid-name': 'El nombre debe tener entre 2 y 100 caracteres.',
  'invalid-email': 'El correo no es válido.',
  'invalid-password': 'La contraseña debe tener entre 8 y 128 caracteres.',
  'head-secretary-exists': 'Ya existe una secretaria o un secretario general activo. No se creó ninguna cuenta.',
  'duplicate-email': 'Ya existe una cuenta con ese correo. No se creó ninguna cuenta.',
};

/** Reads one line without showing it. Resolves undefined when the person cancels with Ctrl-C. */
function readHidden(prompt: string): Promise<string | undefined> {
  const { stdin, stdout } = process;
  return new Promise((resolve) => {
    let value = '';
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      const state = editHiddenInput(value, chunk);
      value = state.value;
      if (!state.done) return;
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      resolve(state.aborted ? undefined : value);
    };
    stdin.on('data', onData);
  });
}

async function askPassword(): Promise<string | undefined> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const first = await readHidden('Contraseña (no se muestra, mínimo 8 caracteres): ');
    if (first === undefined) return undefined;
    if (first.length < 8 || first.length > 128) {
      console.log(PROBLEMS['invalid-password']);
      continue;
    }
    const second = await readHidden('Repita la contraseña: ');
    if (second === undefined) return undefined;
    if (first === second) return first;
    console.log('Las dos contraseñas no coinciden. Vuelva a intentar.');
  }
  return undefined;
}

async function main() {
  const url = databaseUrl();
  if (!url) throw new Error('DATABASE_URL no está definida. Revise backend/.env o la guía de instalación (docs/database.md).');
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Este comando pide la contraseña en la pantalla y debe ejecutarse en una terminal interactiva.');
  }
  // Like the migrate script: the first run may apply migrations that take longer than the server's 10 s statement limit.
  const pool = createPool(url, { statementTimeoutMs: 120_000 });
  try {
    const applied = await runMigrations(pool);
    if (applied.length > 0) console.log(`Se aplicaron ${applied.length} migración(es) de la base de datos.`);
    if (hasActiveHeadSecretary(await createPgUserRepository(pool).list())) {
      console.log(PROBLEMS['head-secretary-exists']);
      process.exitCode = 1;
      return;
    }
    const lines = createInterface({ input: process.stdin, output: process.stdout });
    let name = '';
    let email = '';
    try {
      name = (await lines.question('Nombre y apellido: ')).trim();
      email = (await lines.question('Correo (con este correo inicia sesión): ')).trim();
    } finally {
      lines.close();
    }
    const password = await askPassword();
    if (password === undefined) {
      console.log('Se canceló. No se creó ninguna cuenta.');
      process.exitCode = 1;
      return;
    }
    const result = await createFirstHeadSecretary(pool, { name, email, password });
    if (!result.ok) {
      console.log(PROBLEMS[result.failure]);
      process.exitCode = 1;
      return;
    }
    console.log(`Listo. Se creó la cuenta de ${result.user.name} (${result.user.email}) como secretaria o secretario general. Ya puede iniciar sesión.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
