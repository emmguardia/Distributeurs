import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from './migrations.js';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Base SQLite locale (fichier unique, rien à installer).
 * Chemin par défaut : backend/data/distributeurs.db, modifiable par DB_PATH.
 */
export function openDatabase(path = process.env.DB_PATH || resolve(here, '../data/distributeurs.db')) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

/** Exécute fn dans une transaction ; annule tout en cas d'erreur. */
export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
