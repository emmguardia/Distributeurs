/**
 * Avant la sauvegarde Velero : vide le journal WAL dans le fichier principal,
 * pour que la copie du volume contienne une base complète et cohérente.
 */
import { DatabaseSync } from 'node:sqlite';

const path = process.env.DB_PATH || '/data/distributeurs.db';
const db = new DatabaseSync(path);
db.exec('PRAGMA busy_timeout = 10000; PRAGMA wal_checkpoint(TRUNCATE);');
db.close();
console.log(`checkpoint ok : ${path}`);
