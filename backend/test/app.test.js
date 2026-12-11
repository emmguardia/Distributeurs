import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../db/database.js';
import { createApp } from '../app.js';
import { simulate, mensualite } from '../../shared/simulation.js';
import { defaultScenario } from '../../shared/defaultScenario.js';
import { isAllowed } from '../routes/auth.js';

let server;
let base;
let cookie;

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

before(async () => {
  process.env.DOCUMENTS_DIR = (await import('node:fs')).mkdtempSync((await import('node:os')).tmpdir() + '/dist-docs-');
  const db = openDatabase(':memory:');
  server = createApp(db).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/api/auth/login`, { redirect: 'manual' });
  cookie = login.headers.get('set-cookie').split(';')[0];
});

after(() => server.close());

test('simulation : le scénario de départ donne les chiffres attendus', () => {
  const s = defaultScenario();
  // Sans les frais ajoutés. Le tableau d'origine donnait 10 229 € et 4 955 € ;
  // les prix Promocash (eau, Cristaline pétillante et citronnade, café Segafredo, chocolat Nestlé, sans thé, deux KitKat, liste Promocash complète avec écotaxe) déplacent la moyenne.
  const brut = { ...s, params: { ...s.params, tauxCotisations: 0, pertesTaux: 0 } };
  const r = simulate(brut, 'achat');
  assert.equal(Math.round(r.year1.ventes), 7000);
  assert.equal(Math.round(r.year1.ca), 10242);
  assert.equal(Math.round(r.year1.margeVariable), 5153);
  assert.equal(mensualite(1500, 0.03, 24).toFixed(2), '64.47');
});

test('simulation : la location coûte plus que la marge', () => {
  const r = simulate(defaultScenario(), 'location');
  assert.ok(r.resultatAn < 0);
  assert.equal(r.investissement.total, 0);
});

test('accès Authentik : groupe ou e-mail autorisé', () => {
  const rules = { allowedGroups: ['GRP Distributeurs'], allowedEmails: ['a@b.fr'] };
  assert.equal(isAllowed({ groups: ['GRP Distributeurs'] }, rules), true);
  assert.equal(isAllowed({ groups: ['autre'], email: 'A@b.fr' }, rules), true);
  assert.equal(isAllowed({ groups: [], email: 'x@y.fr' }, rules), false);
  assert.equal(isAllowed({ email: 'a@b.fr', email_verified: false }, rules), false);
});

test('API : refuse une photo qui serait un chemin', async () => {
  const r = await api('POST', '/api/products', {
    name: 'x', category: 'snack', sale_price_cents: 100, pack_price_cents: 50, units_per_pack: 1, min_stock: 0,
    supplier: null, active: true, image: '../../etc/passwd',
  });
  assert.equal(r.status, 400);
});

test('API : refuse sans session', async () => {
  const res = await fetch(`${base}/api/products`);
  assert.equal(res.status, 401);
});

test('API : refuse une écriture venant d\'une autre origine', async () => {
  const res = await fetch(`${base}/api/expenses`, {
    method: 'POST',
    headers: { cookie, origin: 'https://evil.example', 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(res.status, 403);
});

test('API : refuse un hôte inconnu (DNS rebinding)', async () => {
  const { request } = await import('node:http');
  const status = await new Promise((resolve) => {
    const req = request(`${base}/api/auth/mode`, { headers: { host: 'evil.example:80' } }, (res) => resolve(res.statusCode));
    req.end();
  });
  assert.equal(status, 421);
});

test('API : refuse un scénario avec un paramètre au nom bizarre', async () => {
  const r = await api('POST', '/api/scenarios', { name: 'x', data: { params: { __proto__x: 1 }, machines: [], products: [] } });
  assert.equal(r.status, 400);
});

test('parcours complet : achat, remplissage, ventes, prévision', async () => {
  const products = (await api('GET', '/api/products')).body;
  assert.ok(products.length > 30);
  const coca = products.find((p) => p.name === 'Coca-Cola 33 cl');

  const m = await api('POST', '/api/machines', {
    name: 'Boissons hall', type: 'boisson', location: 'Hall', status: 'active',
    purchase_price_cents: 90000, purchase_date: '2026-09-01', card_reader: true, notes: null,
  });
  const slots = (await api('PUT', `/api/machines/${m.body.id}/slots`, {
    slots: [{ code: 'a1', product_id: coca.id, capacity: 30 }],
  })).body.slots;
  assert.equal(slots[0].code, 'A1');

  await api('POST', '/api/stock/purchases', {
    date: '2026-09-01', supplier: 'Promocash', lines: [{ product_id: coca.id, packs: 2, pack_price_cents: 1440 }], // 2 lots de 24
  });

  // Premier remplissage : machine vide, on met 30 canettes
  let r = await api('POST', '/api/refills', {
    machine_id: m.body.id, date: '2026-09-02', lines: [{ slot_id: slots[0].id, counted_qty: 0, added: 30 }],
  });
  assert.equal(r.status, 201);

  // Il en reste 12 : 18 vendues ; 1 abîmée retirée ; on remet à 30
  r = await api('POST', '/api/refills', {
    machine_id: m.body.id, date: '2026-09-09', cash_cents: 2600,
    lines: [{ slot_id: slots[0].id, counted_qty: 12, removed: 1, added: 19 }],
  });
  assert.equal(r.status, 201);

  // Comptage impossible (plus que ce qui restait) refusé
  const bad = await api('POST', '/api/refills', {
    machine_id: m.body.id, date: '2026-09-10', lines: [{ slot_id: slots[0].id, counted_qty: 31 }],
  });
  assert.equal(bad.status, 400);

  // Date dans le futur refusée (elle bloquerait les remplissages suivants)
  const future = await api('POST', '/api/refills', {
    machine_id: m.body.id, date: '2099-01-01', lines: [{ slot_id: slots[0].id, counted_qty: 30 }],
  });
  assert.equal(future.status, 400);

  const stock = (await api('GET', '/api/products')).body.find((p) => p.id === coca.id);
  assert.equal(stock.reserve, 48 - 30 - 19);
  assert.equal(stock.in_machines, 30);

  const dash = (await api('GET', '/api/dashboard')).body;
  assert.equal(dash.totals.sold, 18);
  assert.equal(dash.totals.revenue, 18 * 150);
  assert.equal(dash.cash.collected, 2600);

  const fc = (await api('GET', '/api/stock/forecast')).body.find((f) => f.product_id === coca.id);
  assert.ok(fc.per_day > 0);
  assert.equal(fc.status, 'a_commander'); // 29 en tout, 2,6 vendues par jour : à recommander pour 17 jours

  // Annuler le dernier remplissage remet la machine et la réserve comme avant
  const list = (await api('GET', `/api/refills?machine_id=${m.body.id}`)).body;
  assert.equal((await api('DELETE', `/api/refills/${list[0].id}`)).status, 200);
  const after = (await api('GET', '/api/products')).body.find((p) => p.id === coca.id);
  assert.equal(after.in_machines, 30);
  assert.equal(after.reserve, 18);
  assert.equal((await api('DELETE', `/api/refills/${list[1].id}`)).status, 200);
});

test('qui a fait : prénoms connus seulement', async () => {
  const m = await api('POST', '/api/machines', { name: 'M2', type: 'snack', location: null, status: 'active', purchase_price_cents: 0, purchase_date: null, card_reader: false, notes: null });
  const bad = await api('POST', '/api/machine-events', { machine_id: m.body.id, date: '2026-10-01', type: 'panne', title: 'Spirale bloquée', done_by: ['Inconnu'] });
  assert.equal(bad.status, 400);
  const ok = await api('POST', '/api/machine-events', { machine_id: m.body.id, date: '2026-10-01', type: 'panne', title: 'Spirale bloquée', done_by: ['Enzo'] });
  assert.equal(ok.status, 201);
  const res = await api('POST', `/api/machine-events/${ok.body.id}/resolve`, { date: '2026-10-03', done_by: ['Alexandre'] });
  assert.equal(res.status, 200);
  const list = (await api('GET', `/api/machine-events?machine_id=${m.body.id}`)).body;
  assert.equal(list[0].status, 'resolu');
  assert.deepEqual(list[0].done_by.sort(), ['Alexandre', 'Enzo']);
});

test('documents : PDF accepté, faux PDF refusé, fichier relu', async () => {
  const send = (type, body) => fetch(`${base}/api/documents`, {
    method: 'POST',
    headers: { cookie, 'content-type': type, 'x-title': encodeURIComponent('Contrat école'), 'x-category': 'contrat', 'x-filename': encodeURIComponent('contrat.pdf') },
    body,
  });
  const fake = await send('application/pdf', Buffer.from('<html>pas un pdf</html>'));
  assert.equal(fake.status, 415);
  const ok = await send('application/pdf', Buffer.from('%PDF-1.4\n%fin'));
  assert.equal(ok.status, 201);
  const { id } = await ok.json();
  const file = await fetch(`${base}/api/documents/${id}/file`, { headers: { cookie } });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.match(file.headers.get('content-security-policy'), /sandbox/);
});

test('compta : saisie, total, export sans formule exécutable', async () => {
  const e = await api('POST', '/api/compta/entries', { date: '2026-09-15', direction: 'recette', category: 'apport', label: '=HYPERLINK("x")', amount_cents: 100000, method: 'virement', done_by: ['Enzo', 'Alexandre'] });
  assert.equal(e.status, 201);
  const c = (await api('GET', '/api/compta')).body;
  assert.ok(c.totals.recette >= 100000);
  const csv = await (await fetch(`${base}/api/compta/export.csv`, { headers: { cookie } })).text();
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /Enzo \+ Alexandre/);
});

test('péremption, fond de caisse, associés, commission', async () => {
  const products = (await api('GET', '/api/products')).body;
  const kb = products.find((p) => p.name.startsWith('Kinder Bueno 43'));
  const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const later = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
  // Deux lots : le vieux périme bientôt, le récent beaucoup plus tard
  await api('POST', '/api/stock/purchases', { date: '2026-09-01', supplier: 'Promocash', paid_by: 'Enzo', lines: [{ product_id: kb.id, packs: 1, pack_price_cents: 3000, expiry_date: soon }] });
  await api('POST', '/api/stock/purchases', { date: '2026-09-10', supplier: 'Promocash', lines: [{ product_id: kb.id, packs: 1, pack_price_cents: 3000, expiry_date: later }] });
  const exp = (await api('GET', '/api/stock/expiry')).body.filter((l) => l.product_id === kb.id);
  assert.equal(exp[0].expiry_date, soon);
  assert.equal(exp[0].remaining, 30);
  const dash = (await api('GET', '/api/dashboard')).body;
  assert.ok(dash.alerts.expiring.some((l) => l.product_id === kb.id));

  // Fond de caisse : ajout, comptage avec écart, retrait trop grand refusé
  const m = await api('POST', '/api/machines', { name: 'M3', type: 'boisson', location: null, status: 'active', purchase_price_cents: 0, purchase_date: null, card_reader: false, notes: null });
  await api('POST', `/api/machines/${m.body.id}/float`, { date: '2026-09-01', kind: 'ajout', amount_cents: 5000, done_by: ['Enzo'] });
  const count = await api('POST', `/api/machines/${m.body.id}/float`, { date: '2026-09-08', kind: 'comptage', amount_cents: 4800 });
  assert.equal(count.body.balance, 4800);
  const tooMuch = await api('POST', `/api/machines/${m.body.id}/float`, { date: '2026-09-09', kind: 'retrait', amount_cents: 9999 });
  assert.equal(tooMuch.status, 400);

  // Associés : Enzo a avancé 30 € d'achat → Alexandre lui doit 15 €
  const p1 = (await api('GET', '/api/compta/partners')).body;
  const enzo = p1.balances.find((b) => b.person === 'Enzo');
  assert.ok(enzo.avances >= 3000);
  assert.ok(p1.settle.some((s) => s.from === 'Alexandre' && s.to === 'Enzo'));
  const before = p1.settle.find((s) => s.from === 'Alexandre').amount_cents;
  const after = (await api('POST', '/api/compta/transfers', { date: '2026-09-20', from_person: 'Alexandre', to_person: 'Enzo', amount_cents: before })).body;
  assert.equal(after.settle.length, 0);

  // Commission : un versement rattaché au mois
  const c = await api('POST', '/api/compta/entries', { date: '2026-10-05', direction: 'depense', category: 'commission', label: 'Commission septembre', amount_cents: 100, method: 'virement', period: '2026-09' });
  assert.equal(c.status, 201);
  const months = (await api('GET', '/api/compta/commission')).body;
  assert.ok(months.find((x) => x.month === '2026-09').paid >= 100);
});

test('prendre pour soi : seulement dans la réserve, compté par personne', async () => {
  const products = (await api('GET', '/api/products')).body;
  const oreo = products.find((p) => p.name === 'Oreo 66 g');
  assert.equal(oreo.image, 'oreo.webp');
  const none = await api('POST', '/api/stock/personal', { product_id: oreo.id, person: 'Enzo', qty: 1, date: '2026-12-11' });
  assert.equal(none.status, 400); // réserve vide
  await api('POST', '/api/stock/purchases', { date: '2026-12-11', supplier: 'Promocash', lines: [{ product_id: oreo.id, packs: 1, pack_price_cents: 1700 }] });
  const ok = await api('POST', '/api/stock/personal', { product_id: oreo.id, person: 'Alexandre', qty: 2, date: '2026-12-11' });
  assert.equal(ok.status, 201);
  const after = (await api('GET', '/api/products')).body.find((p) => p.id === oreo.id);
  assert.equal(after.reserve, 18);
  const perso = (await api('GET', '/api/stock/personal')).body;
  assert.equal(perso.totals.find((t) => t.person === 'Alexandre').units, 2);
  const partners = (await api('GET', '/api/compta/partners')).body;
  assert.ok(!partners.settle.some((s) => s.amount_cents === 170)); // aucune dette créée
});

test('connecteur MCP : lien personnel, outils, révocation', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const bad = await api('POST', '/api/mcp-tokens', { person: 'Inconnu' });
  assert.equal(bad.status, 400);
  const created = await api('POST', '/api/mcp-tokens', { person: 'Alexandre', label: 'Claude d\'Alexandre' });
  assert.equal(created.status, 201);
  const url = new URL(new URL(created.body.url).pathname, base);

  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(url));
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const n of ['resume', 'a_faire', 'stock', 'commande_conseillee', 'machines', 'machine_detail', 'tarifs', 'compta', 'simulation', 'catalogue_machines', 'signaler_souci']) {
    assert.ok(names.includes(n), `outil ${n}`);
  }
  const resume = await client.callTool({ name: 'resume', arguments: { periode: 'tout' } });
  assert.match(resume.content[0].text, /chiffre d'affaires/);
  const order = await client.callTool({ name: 'commande_conseillee', arguments: { mode: 'drive' } });
  assert.match(order.content[0].text, /minimum/);
  const souci = await client.callTool({ name: 'signaler_souci', arguments: { machine: 'Boissons hall', titre: 'Écran éteint' } });
  assert.match(souci.content[0].text, /au nom de Alexandre/);
  await client.close();

  const list = (await api('GET', '/api/mcp-tokens')).body;
  await api('DELETE', `/api/mcp-tokens/${list[0].id}`);
  const after = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(after.status, 404);
});

test('connecteur MCP : connexion Authentik (jeton JWT vérifié)', async () => {
  const { createServer } = await import('node:http');
  const { generateKeyPair, exportJWK, SignJWT } = await import('jose');
  const { env } = await import('../config/env.js');
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');

  // Faux Authentik : découverte OIDC + clés publiques
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const idp = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url.endsWith('/.well-known/openid-configuration')) return res.end(JSON.stringify({ issuer: env.mcpOauth.issuer, jwks_uri: `${env.mcpOauth.issuer}jwks/` }));
    if (req.url.endsWith('/jwks/')) return res.end(JSON.stringify({ keys: [jwk] }));
    res.statusCode = 404; res.end('{}');
  }).listen(0, '127.0.0.1');
  await new Promise((r) => idp.once('listening', r));
  env.mcpOauth.issuer = `http://127.0.0.1:${idp.address().port}/application/o/distributeurs-mcp/`;
  env.mcpOauth.clientId = 'client-test';
  const token = (claims, aud = 'client-test') => new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(env.mcpOauth.issuer).setAudience(aud).setIssuedAt().setExpirationTime('5m').sign(privateKey);
  const post = (auth) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });

  try {
    const meta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
    assert.deepEqual(meta.authorization_servers, [env.mcpOauth.issuer]);
    const anon = await post();
    assert.equal(anon.status, 401);
    assert.match(anon.headers.get('www-authenticate'), /resource_metadata=/);
    assert.equal((await post(await token({ preferred_username: 'a.gressel' }, 'autre-client'))).status, 401);
    assert.equal((await post(await token({ name: 'Jean Dupont', preferred_username: 'j.dupont' }))).status, 403);

    const good = await token({ name: 'Alexandre Gressel', preferred_username: 'a.gressel', email: 'x@y.fr' });
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${good}` } } }));
    const souci = await client.callTool({ name: 'signaler_souci', arguments: { machine: 'Boissons hall', titre: 'Monnayeur plein' } });
    assert.match(souci.content[0].text, /au nom de Alexandre/);
    await client.close();
  } finally {
    env.mcpOauth.issuer = null;
    env.mcpOauth.clientId = null;
    idp.close();
  }
});
