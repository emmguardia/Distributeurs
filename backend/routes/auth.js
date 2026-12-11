import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import * as client from 'openid-client';
import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';

export const SESSION_COOKIE = 'dist_sid';
const LOGIN_COOKIE = 'dist_login';
const LOGIN_TTL_MS = 10 * 60 * 1000;

const hash = (token) => createHash('sha256').update(token).digest('hex');
const now = () => new Date().toISOString();

function cookieOptions(maxAgeMs) {
  return { httpOnly: true, sameSite: 'lax', secure: env.secureCookies, path: '/', maxAge: maxAgeMs };
}

export function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/* Découverte Authentik faite une seule fois, puis gardée en mémoire. */
let oidcConfig;
async function getOidcConfig() {
  if (!oidcConfig) {
    oidcConfig = await client.discovery(
      new URL(env.oidc.issuer),
      env.oidc.clientId,
      env.oidc.clientSecret,
    );
  }
  return oidcConfig;
}

/* Paramètres d'une connexion en cours (state, nonce, PKCE), 10 min max, en mémoire. */
const pendingLogins = new Map();
function purgePending() {
  const t = Date.now();
  for (const [k, v] of pendingLogins) if (v.expires < t) pendingLogins.delete(k);
}

/** Vérifie que l'utilisateur Authentik a le droit d'entrer (groupe ou e-mail autorisé). */
export function isAllowed(claims, { allowedGroups, allowedEmails }) {
  if (!allowedGroups.length && !allowedEmails.length) return true;
  const groups = Array.isArray(claims.groups) ? claims.groups : [];
  if (allowedGroups.some((g) => groups.includes(g))) return true;
  const email = String(claims.email || '').toLowerCase();
  return Boolean(email) && claims.email_verified !== false && allowedEmails.includes(email);
}

function openSession(db, res, user) {
  db.prepare(`INSERT INTO users (id, email, name, groups, last_login, username) VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET email = excluded.email, name = excluded.name,
              groups = excluded.groups, last_login = excluded.last_login, username = excluded.username`)
    .run(user.id, user.email ?? null, user.name ?? null, JSON.stringify(user.groups ?? []), now(), user.username ?? null);
  const token = randomBytes(32).toString('base64url');
  const maxAge = env.sessionDays * 86_400_000;
  db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(hash(token), user.id, now(), new Date(Date.now() + maxAge).toISOString());
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  res.cookie(SESSION_COOKIE, token, cookieOptions(maxAge));
}

export function getSessionUser(db, req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const row = db.prepare(`SELECT u.id, u.email, u.name, u.groups, u.username FROM sessions s JOIN users u ON u.id = s.user_id
                          WHERE s.id = ? AND s.expires_at > ?`).get(hash(token), now());
  if (!row) return null;
  return { id: row.id, email: row.email, name: row.name, username: row.username, groups: JSON.parse(row.groups) };
}

export function authRouter(db) {
  const router = Router();

  router.get('/mode', (_req, res) => res.json({ mode: env.authMode }));

  router.get('/me', (req, res) => {
    const user = getSessionUser(db, req);
    if (!user) return res.status(401).json({ error: 'Non connecté', mode: env.authMode });
    res.json({ user, mode: env.authMode });
  });

  router.get('/login', async (_req, res, next) => {
    try {
      if (env.authMode === 'local') {
        openSession(db, res, { id: 'local', name: 'Utilisateur local', email: null, groups: [] });
        return res.redirect('/');
      }
      const config = await getOidcConfig();
      purgePending();
      const id = randomBytes(24).toString('base64url');
      const codeVerifier = client.randomPKCECodeVerifier();
      const state = client.randomState();
      const nonce = client.randomNonce();
      pendingLogins.set(id, { codeVerifier, state, nonce, expires: Date.now() + LOGIN_TTL_MS });
      const url = client.buildAuthorizationUrl(config, {
        redirect_uri: env.oidc.redirectUri,
        scope: env.oidc.scope,
        code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: 'S256',
        state,
        nonce,
      });
      res.cookie(LOGIN_COOKIE, id, cookieOptions(LOGIN_TTL_MS));
      res.redirect(url.href);
    } catch (err) {
      next(err);
    }
  });

  router.get('/callback', async (req, res, next) => {
    try {
      if (env.authMode !== 'oidc') throw new HttpError(404, 'Route introuvable');
      const id = readCookie(req, LOGIN_COOKIE);
      const pending = id && pendingLogins.get(id);
      res.clearCookie(LOGIN_COOKIE, { path: '/' });
      if (!pending || pending.expires < Date.now()) {
        return res.redirect('/connexion?erreur=expiree');
      }
      pendingLogins.delete(id);
      const config = await getOidcConfig();
      // URL de retour reconstruite depuis APP_URL (pas depuis l'en-tête Host, falsifiable).
      const current = new URL(req.originalUrl, env.appUrl);
      const tokens = await client.authorizationCodeGrant(config, current, {
        pkceCodeVerifier: pending.codeVerifier,
        expectedState: pending.state,
        expectedNonce: pending.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!isAllowed(claims, env.oidc)) {
        console.warn(JSON.stringify({ event: 'login_refused', sub: claims.sub, email: claims.email }));
        return res.redirect('/connexion?erreur=refuse');
      }
      openSession(db, res, {
        id: `oidc:${claims.sub}`,
        email: claims.email,
        username: claims.preferred_username || null,
        name: claims.name || claims.preferred_username || claims.email,
        groups: Array.isArray(claims.groups) ? claims.groups : [],
      });
      res.redirect('/');
    } catch (err) {
      console.error('[auth] échec du retour Authentik :', err?.message);
      res.redirect('/connexion?erreur=echec');
    }
  });

  router.post('/logout', (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) db.prepare('DELETE FROM sessions WHERE id = ?').run(hash(token));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  return router;
}
