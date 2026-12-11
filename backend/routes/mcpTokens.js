import { Router } from 'express';
import { env } from '../config/env.js';

/** Infos pour brancher le connecteur Claude (affichées dans Réglages). */
export function mcpConfigRouter() {
  const router = Router();
  router.get('/config', (_req, res) => {
    res.json({
      url: new URL('/mcp', env.appUrl).href,
      oauth: Boolean(env.mcpOauth.issuer && env.mcpOauth.clientId),
      clientId: env.mcpOauth.clientId,
    });
  });
  return router;
}
