import { readFile } from 'node:fs/promises';

/**
 * Reads a JSON data file for an importer. A file that does not exist has nothing to import (`undefined`); a file that
 * is not valid JSON stops the import with the file's name, so nothing is half-read.
 */
export async function readJsonFileIfPresent(filePath: string): Promise<unknown> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${(error as Error).message}`);
  }
}
