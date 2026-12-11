import 'dotenv/config';

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

const appUrl = new URL(process.env.APP_URL || 'http://localhost:5317');
const host = process.env.HOST || '127.0.0.1';
const oidcConfigured = Boolean(process.env.OIDC_ISSUER && process.env.OIDC_CLIENT_ID);
const loopback = ['127.0.0.1', '::1', 'localhost'].includes(host);

/**
 * Mode de connexion :
 * - "oidc"  : Authentik (par défaut dès que OIDC_ISSUER et OIDC_CLIENT_ID sont remplis) ;
 * - "local" : un seul utilisateur local, sans mot de passe. Autorisé UNIQUEMENT si le serveur
 *             n'écoute que sur la machine (127.0.0.1) : personne d'autre ne peut l'atteindre.
 */
const requestedMode = process.env.AUTH_MODE || (oidcConfigured ? 'oidc' : 'local');
if (requestedMode === 'local' && !loopback) {
  throw new Error('AUTH_MODE=local interdit quand HOST n\'est pas 127.0.0.1 : configure Authentik (OIDC_*).');
}
if (requestedMode === 'oidc' && !oidcConfigured) {
  throw new Error('AUTH_MODE=oidc : OIDC_ISSUER et OIDC_CLIENT_ID sont obligatoires.');
}
if (!['oidc', 'local'].includes(requestedMode)) {
  throw new Error(`AUTH_MODE inconnu : ${requestedMode} (attendu : oidc ou local)`);
}
// Authentik contient aussi des comptes clients : sans restriction, n'importe lequel pourrait entrer.
if (requestedMode === 'oidc' && !list(process.env.OIDC_ALLOWED_GROUPS).length && !list(process.env.OIDC_ALLOWED_EMAILS).length) {
  throw new Error('Authentik : renseigne OIDC_ALLOWED_GROUPS ou OIDC_ALLOWED_EMAILS pour limiter qui peut entrer.');
}
if (requestedMode === 'oidc' && appUrl.protocol !== 'https:' && !loopback) {
  throw new Error('APP_URL doit être en https dès que l\'app est accessible depuis le réseau.');
}

export const env = {
  port: Number(process.env.PORT || 5318),
  host,
  appUrl,
  secureCookies: appUrl.protocol === 'https:',
  authMode: requestedMode,
  oidc: {
    issuer: process.env.OIDC_ISSUER,
    clientId: process.env.OIDC_CLIENT_ID,
    clientSecret: process.env.OIDC_CLIENT_SECRET || undefined,
    scope: process.env.OIDC_SCOPE || 'openid profile email',
    allowedGroups: list(process.env.OIDC_ALLOWED_GROUPS),
    allowedEmails: list(process.env.OIDC_ALLOWED_EMAILS).map((e) => e.toLowerCase()),
    redirectUri: new URL('/api/auth/callback', appUrl).href,
  },
  // Un compte retiré du groupe Authentik garde sa session jusqu'à expiration : durée courte en mode Authentik.
  sessionDays: Math.max(1, Number(process.env.SESSION_DAYS || (requestedMode === 'oidc' ? 7 : 30))),
  serveFront: process.env.SERVE_FRONT === 'true',
  behindCloudflare: process.env.BEHIND_CLOUDFLARE === 'true',
  // Connecteur Claude : application Authentik dédiée (client public, PKCE)
  mcpOauth: {
    issuer: process.env.MCP_OAUTH_ISSUER || null,
    clientId: process.env.MCP_OAUTH_CLIENT_ID || null,
  },
};
