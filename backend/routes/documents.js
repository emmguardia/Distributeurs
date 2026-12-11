import express, { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { now, parseId, text } from '../lib/validate.js';

export const DOC_TYPES = {
  'application/pdf': { ext: 'pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/webp': { ext: 'webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
};
const MAX_BYTES = 15 * 1024 * 1024;
const CATEGORIES = ['contrat', 'facture', 'justificatif', 'notice', 'administratif', 'autre'];

export function documentsDir() {
  const db = process.env.DB_PATH && process.env.DB_PATH !== ':memory:' ? process.env.DB_PATH : resolve('data/distributeurs.db');
  return process.env.DOCUMENTS_DIR || join(dirname(db), 'documents');
}

const meta = z.object({
  title: text(160).min(1),
  category: z.enum(CATEGORIES),
  original_name: text(200).min(1),
  machine_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
});

/**
 * Documents : le fichier arrive brut (corps = le fichier, Content-Type = son type),
 * les informations dans des en-têtes. Types autorisés : PDF, PNG, JPEG, WebP, vérifiés
 * sur leurs premiers octets. Fichiers rangés hors du site, sous un nom aléatoire.
 */
export function documentsRouter(db) {
  const router = Router();
  const dir = documentsDir();
  mkdirSync(dir, { recursive: true });

  router.get('/', (_req, res) => {
    res.json(db.prepare(`SELECT d.*, m.name AS machine_name FROM documents d LEFT JOIN machines m ON m.id = d.machine_id
      ORDER BY d.created_at DESC LIMIT 500`).all());
  });

  router.post('/', express.raw({ type: Object.keys(DOC_TYPES), limit: MAX_BYTES }), (req, res) => {
    const type = DOC_TYPES[req.headers['content-type']];
    if (!type || !Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(415, 'Fichier PDF, PNG, JPEG ou WebP attendu');
    if (!type.magic(req.body)) throw new HttpError(415, 'Le contenu du fichier ne correspond pas à son type');
    const m = meta.parse({
      title: decodeURIComponent(req.headers['x-title'] || ''),
      category: req.headers['x-category'],
      original_name: decodeURIComponent(req.headers['x-filename'] || 'document'),
      machine_id: req.headers['x-machine-id'] || null,
    });
    const stored = `${randomUUID()}.${type.ext}`;
    writeFileSync(join(dir, stored), req.body, { mode: 0o600 });
    const { lastInsertRowid } = db.prepare(`INSERT INTO documents (title, category, stored_name, original_name, mime, size, machine_id, uploaded_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(m.title, m.category, stored, m.original_name, req.headers['content-type'], req.body.length, m.machine_id, req.user.name || req.user.id, now());
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  router.get('/:id/file', (req, res) => {
    const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(parseId(req.params.id));
    if (!d) throw new HttpError(404, 'Document introuvable');
    const path = join(dir, d.stored_name);
    if (!existsSync(path)) throw new HttpError(404, 'Fichier introuvable sur le disque');
    const name = encodeURIComponent(d.original_name).replace(/['()]/g, escape);
    res.set({
      'Content-Type': d.mime,
      'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${name}`,
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.send(readFileSync(path));
  });

  router.delete('/:id', (req, res) => {
    const id = parseId(req.params.id);
    const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!d) throw new HttpError(404, 'Document introuvable');
    db.prepare('UPDATE purchases SET document_id = NULL WHERE document_id = ?').run(id);
    db.prepare('UPDATE expenses SET document_id = NULL WHERE document_id = ?').run(id);
    db.prepare('DELETE FROM documents WHERE id = ?').run(id);
    try { unlinkSync(join(dir, d.stored_name)); } catch { /* déjà absent */ }
    res.json({ ok: true });
  });

  return router;
}
