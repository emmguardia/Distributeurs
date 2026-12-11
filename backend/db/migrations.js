/**
 * Migrations SQLite, appliquées dans l'ordre au démarrage.
 * Ne jamais modifier une migration déjà appliquée : en ajouter une nouvelle.
 * Montants en centimes (entiers) pour éviter les erreurs d'arrondi.
 */
const MIGRATIONS = [
  {
    id: 1,
    name: 'schema_initial',
    sql: `
      CREATE TABLE users (
        id          TEXT PRIMARY KEY,           -- sub OIDC
        email       TEXT,
        name        TEXT,
        groups      TEXT NOT NULL DEFAULT '[]',
        last_login  TEXT NOT NULL
      );

      CREATE TABLE sessions (
        id          TEXT PRIMARY KEY,           -- SHA-256 du jeton du cookie
        user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at  TEXT NOT NULL,
        expires_at  TEXT NOT NULL
      );
      CREATE INDEX sessions_expires ON sessions(expires_at);

      CREATE TABLE settings (
        key    TEXT PRIMARY KEY,
        value  TEXT NOT NULL
      );

      CREATE TABLE scenarios (
        id            INTEGER PRIMARY KEY,
        name          TEXT NOT NULL,
        data          TEXT NOT NULL,             -- JSON : hypothèses, machines, produits
        is_reference  INTEGER NOT NULL DEFAULT 0,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );

      CREATE TABLE products (
        id                INTEGER PRIMARY KEY,
        name              TEXT NOT NULL,
        category          TEXT NOT NULL DEFAULT 'snack',   -- snack | boisson | cafe | autre
        sale_price_cents  INTEGER NOT NULL CHECK (sale_price_cents >= 0),
        pack_price_cents  INTEGER NOT NULL CHECK (pack_price_cents >= 0),
        units_per_pack    INTEGER NOT NULL DEFAULT 1 CHECK (units_per_pack >= 1),
        min_stock         INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
        supplier          TEXT,
        active            INTEGER NOT NULL DEFAULT 1,
        created_at        TEXT NOT NULL
      );

      CREATE TABLE machines (
        id                    INTEGER PRIMARY KEY,
        name                  TEXT NOT NULL,
        type                  TEXT NOT NULL DEFAULT 'snack',  -- snack | boisson | cafe | mixte
        location              TEXT,
        status                TEXT NOT NULL DEFAULT 'active', -- active | stock | panne
        purchase_price_cents  INTEGER NOT NULL DEFAULT 0,
        purchase_date         TEXT,
        card_reader           INTEGER NOT NULL DEFAULT 0,
        notes                 TEXT,
        created_at            TEXT NOT NULL
      );

      CREATE TABLE slots (
        id          INTEGER PRIMARY KEY,
        machine_id  INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
        code        TEXT NOT NULL,
        product_id  INTEGER REFERENCES products(id) ON DELETE SET NULL,
        capacity    INTEGER NOT NULL DEFAULT 10 CHECK (capacity >= 0),
        quantity    INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
        position    INTEGER NOT NULL DEFAULT 0,
        UNIQUE (machine_id, code)
      );

      CREATE TABLE purchases (
        id          INTEGER PRIMARY KEY,
        date        TEXT NOT NULL,
        supplier    TEXT,
        note        TEXT,
        created_by  TEXT,
        created_at  TEXT NOT NULL
      );

      CREATE TABLE purchase_lines (
        id               INTEGER PRIMARY KEY,
        purchase_id      INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
        product_id       INTEGER NOT NULL REFERENCES products(id),
        packs            INTEGER NOT NULL CHECK (packs >= 0),
        units            INTEGER NOT NULL CHECK (units > 0),
        unit_cost_cents  INTEGER NOT NULL CHECK (unit_cost_cents >= 0)
      );

      CREATE TABLE refills (
        id          INTEGER PRIMARY KEY,
        machine_id  INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
        date        TEXT NOT NULL,
        cash_cents  INTEGER,                      -- monnaie relevée (facultatif)
        card_cents  INTEGER,                      -- ventes CB relevées (facultatif)
        note        TEXT,
        created_by  TEXT,
        created_at  TEXT NOT NULL
      );

      CREATE TABLE refill_lines (
        id                INTEGER PRIMARY KEY,
        refill_id         INTEGER NOT NULL REFERENCES refills(id) ON DELETE CASCADE,
        slot_id           INTEGER REFERENCES slots(id) ON DELETE SET NULL,
        slot_code         TEXT NOT NULL,
        product_id        INTEGER REFERENCES products(id),
        previous_qty      INTEGER NOT NULL,     -- quantité laissée à la visite précédente
        counted_qty       INTEGER NOT NULL,     -- quantité comptée en arrivant
        sold              INTEGER NOT NULL,     -- previous_qty - counted_qty
        removed           INTEGER NOT NULL DEFAULT 0,  -- retirés (périmés, abîmés)
        added             INTEGER NOT NULL DEFAULT 0,  -- ajoutés depuis la réserve
        unit_price_cents  INTEGER NOT NULL DEFAULT 0,
        unit_cost_cents   INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX refill_lines_refill ON refill_lines(refill_id);

      CREATE TABLE stock_moves (
        id               INTEGER PRIMARY KEY,
        product_id       INTEGER NOT NULL REFERENCES products(id),
        date             TEXT NOT NULL,
        qty              INTEGER NOT NULL,       -- + entrée en réserve, - sortie
        reason           TEXT NOT NULL,          -- achat | remplissage | perte | ajustement
        ref_type         TEXT,
        ref_id           INTEGER,
        unit_cost_cents  INTEGER NOT NULL DEFAULT 0,
        note             TEXT,
        created_at       TEXT NOT NULL
      );
      CREATE INDEX stock_moves_product ON stock_moves(product_id);
      CREATE INDEX stock_moves_ref ON stock_moves(ref_type, ref_id);

      CREATE TABLE expenses (
        id            INTEGER PRIMARY KEY,
        date          TEXT NOT NULL,
        category      TEXT NOT NULL,
        amount_cents  INTEGER NOT NULL CHECK (amount_cents >= 0),
        machine_id    INTEGER REFERENCES machines(id) ON DELETE SET NULL,
        note          TEXT,
        created_at    TEXT NOT NULL
      );
    `,
  },
  {
    id: 2,
    name: 'photo_produits',
    sql: 'ALTER TABLE products ADD COLUMN image TEXT;',
  },
  {
    id: 3,
    name: 'qui_journal_documents_compta',
    sql: `
      -- Qui a fait l'action : liste JSON de prénoms (ex. ["Enzo","Alexandre"])
      ALTER TABLE refills   ADD COLUMN done_by TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE purchases ADD COLUMN done_by TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE expenses  ADD COLUMN done_by TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE purchases ADD COLUMN document_id INTEGER;
      ALTER TABLE expenses  ADD COLUMN document_id INTEGER;

      -- Carnet de chaque machine : pannes, réparations, entretien
      CREATE TABLE machine_events (
        id           INTEGER PRIMARY KEY,
        machine_id   INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
        date         TEXT NOT NULL,
        type         TEXT NOT NULL,             -- panne | reparation | entretien | nettoyage | autre
        title        TEXT NOT NULL,
        details      TEXT,
        cost_cents   INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
        status       TEXT NOT NULL DEFAULT 'ouvert',  -- ouvert | resolu
        resolved_at  TEXT,
        done_by      TEXT NOT NULL DEFAULT '[]',
        created_at   TEXT NOT NULL
      );
      CREATE INDEX machine_events_machine ON machine_events(machine_id, date);

      -- Documents (contrats, factures, notices, justificatifs), fichiers sur le volume
      CREATE TABLE documents (
        id             INTEGER PRIMARY KEY,
        title          TEXT NOT NULL,
        category       TEXT NOT NULL,           -- contrat | facture | justificatif | notice | administratif | autre
        stored_name    TEXT NOT NULL UNIQUE,
        original_name  TEXT NOT NULL,
        mime           TEXT NOT NULL,
        size           INTEGER NOT NULL,
        machine_id     INTEGER REFERENCES machines(id) ON DELETE SET NULL,
        uploaded_by    TEXT,
        created_at     TEXT NOT NULL
      );

      -- Recettes et dépenses saisies à la main (apports, remboursements, autres)
      CREATE TABLE ledger_entries (
        id            INTEGER PRIMARY KEY,
        date          TEXT NOT NULL,
        direction     TEXT NOT NULL CHECK (direction IN ('recette', 'depense')),
        category      TEXT NOT NULL,
        label         TEXT NOT NULL,
        amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
        method        TEXT NOT NULL,            -- especes | cb | virement | sumup | stripe | autre
        document_id   INTEGER REFERENCES documents(id) ON DELETE SET NULL,
        done_by       TEXT NOT NULL DEFAULT '[]',
        created_at    TEXT NOT NULL
      );
    `,
  },
  {
    id: 4,
    name: 'peremption_caisse_associes_contrat_notifs',
    sql: `
      -- Date limite de consommation de chaque lot acheté
      ALTER TABLE purchase_lines ADD COLUMN expiry_date TEXT;

      -- Qui a payé de sa poche (NULL = argent commun)
      ALTER TABLE purchases      ADD COLUMN paid_by TEXT;
      ALTER TABLE expenses       ADD COLUMN paid_by TEXT;
      ALTER TABLE ledger_entries ADD COLUMN paid_by TEXT;
      -- Mois concerné par un paiement de commission à l'école (AAAA-MM)
      ALTER TABLE ledger_entries ADD COLUMN period TEXT;

      -- Fond de caisse du monnayeur : monnaie laissée pour rendre la monnaie
      CREATE TABLE cash_float_moves (
        id            INTEGER PRIMARY KEY,
        machine_id    INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
        date          TEXT NOT NULL,
        kind          TEXT NOT NULL,          -- ajout | retrait | comptage
        amount_cents  INTEGER NOT NULL,       -- signé : + ajout, - retrait, écart pour un comptage
        counted_cents INTEGER,                -- montant compté (comptage seulement)
        note          TEXT,
        done_by       TEXT NOT NULL DEFAULT '[]',
        created_at    TEXT NOT NULL
      );

      -- Remboursements entre associés
      CREATE TABLE partner_transfers (
        id            INTEGER PRIMARY KEY,
        date          TEXT NOT NULL,
        from_person   TEXT NOT NULL,
        to_person     TEXT NOT NULL,
        amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
        note          TEXT,
        created_at    TEXT NOT NULL
      );

      -- Notifications déjà envoyées (pas de doublon)
      CREATE TABLE notifications_sent (
        key      TEXT PRIMARY KEY,
        sent_at  TEXT NOT NULL
      );
    `,
  },
  {
    id: 5,
    name: 'modele_machine_canettes_perso',
    sql: `
      ALTER TABLE machines ADD COLUMN model TEXT;          -- modèle du catalogue (ex. asl-necta-snakky)
      ALTER TABLE stock_moves ADD COLUMN taken_by TEXT;    -- associé qui a pris un produit pour lui
    `,
  },
  {
    id: 6,
    name: 'connecteurs_mcp',
    sql: `
      -- Liens personnels du connecteur Claude (MCP) : le jeton n'est gardé que haché
      CREATE TABLE mcp_tokens (
        id            INTEGER PRIMARY KEY,
        person        TEXT NOT NULL,
        token_hash    TEXT NOT NULL UNIQUE,
        label         TEXT,
        created_by    TEXT,
        created_at    TEXT NOT NULL,
        last_used_at  TEXT,
        revoked_at    TEXT
      );
    `,
  },
  {
    id: 7,
    name: 'suppression_liens_personnels',
    sql: 'DROP TABLE IF EXISTS mcp_tokens;',   // connecteur Claude : seulement la connexion Authentik
  },
  {
    id: 8,
    name: 'identifiant_utilisateur',
    sql: 'ALTER TABLE users ADD COLUMN username TEXT;',
  },
];

export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS _migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const done = new Set(db.prepare('SELECT id FROM _migrations').all().map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
