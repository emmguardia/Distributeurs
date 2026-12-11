import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from '../config/env.js';
import { getSettings } from '../services/settings.js';

/*
 * Connexion du connecteur Claude par Authentik (OAuth 2.1, client public avec PKCE).
 * Claude obtient un jeton d'accès Authentik (JWT signé) ; on vérifie ici sa signature,
 * son émetteur, son destinataire (notre client) et sa date, puis on retrouve l'associé.
 * Qui peut se connecter est décidé côté Authentik (groupes GRP Distributeurs et GRP Admins).
 */
let jwks;
let jwksIssuer;
async function keys() {
  if (!jwks || jwksIssuer !== env.mcpOauth.issuer) {
    const res = await fetch(new URL('.well-known/openid-configuration', env.mcpOauth.issuer), { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`découverte OIDC impossible (${res.status})`);
    const { jwks_uri: uri } = await res.json();
    jwks = createRemoteJWKSet(new URL(uri), { cooldownDuration: 60_000 });
    jwksIssuer = env.mcpOauth.issuer;
  }
  return jwks;
}

export const oauthEnabled = () => Boolean(env.mcpOauth.issuer && env.mcpOauth.clientId);

export function resourceUrl() {
  return new URL('/mcp', env.appUrl).href;
}

export function protectedResourceMetadata() {
  return {
    resource: resourceUrl(),
    authorization_servers: [env.mcpOauth.issuer],
    scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
    bearer_methods_supported: ['header'],
    resource_name: 'Distributeurs',
  };
}

/** Associé correspondant au compte Authentik (prénom, identifiant ou début d'e-mail). */
export function memberFor(db, claims) {
  const { members, memberAccounts = {} } = getSettings(db);
  const ids = [claims.preferred_username, claims.email].filter(Boolean).map((x) => String(x).toLowerCase());
  const declared = members.find((m) => (memberAccounts[m] || []).some((a) => ids.includes(String(a).toLowerCase())));
  if (declared) return declared;
  const candidates = [
    claims.given_name, String(claims.name || '').split(/\s+/)[0], claims.preferred_username,
    String(claims.preferred_username || '').split(/[._-]/)[0], String(claims.email || '').split('@')[0].split(/[._-]/)[0],
  ].filter(Boolean).map((x) => String(x).toLowerCase());
  const byFirst = members.find((m) => candidates.includes(m.toLowerCase()));
  if (byFirst) return byFirst;
  // Identifiant du type a.gressel : l'initiale suffit si elle ne désigne qu'un associé
  const initial = String(claims.preferred_username || '').match(/^([a-z])\./i)?.[1]?.toLowerCase();
  const byInitial = initial ? members.filter((m) => m[0].toLowerCase() === initial) : [];
  return byInitial.length === 1 ? byInitial[0] : null;
}

/** Vérifie le jeton et renvoie l'associé, sinon lève une erreur. */
export async function personFromBearer(db, token) {
  const { payload } = await jwtVerify(token, await keys(), {
    issuer: env.mcpOauth.issuer,
    audience: env.mcpOauth.clientId,
    algorithms: ['RS256', 'ES256', 'PS256'],
    clockTolerance: 30,
  });
  const person = memberFor(db, payload);
  if (!person) throw Object.assign(new Error('compte Authentik sans associé correspondant'), { status: 403 });
  return person;
}
