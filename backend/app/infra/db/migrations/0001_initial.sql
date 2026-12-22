CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'declined', 'expired', 'refunded')),
    charge_state TEXT NOT NULL CHECK (charge_state IN ('in_flight', 'created', 'ambiguous', 'not_charged')),
    nickname TEXT NOT NULL,
    message TEXT,
    immortal_tier TEXT NOT NULL CHECK (immortal_tier IN ('none', 'gold', 'legendary')),
    gifts_cents INTEGER NOT NULL CHECK (gifts_cents > 0),
    immortal_cents INTEGER NOT NULL CHECK (immortal_cents >= 0),
    method TEXT NOT NULL CHECK (method IN ('pix', 'credit_card')),
    installments INTEGER NOT NULL CHECK (installments BETWEEN 1 AND 21),
    payer_name TEXT NOT NULL,
    payer_email TEXT NOT NULL,
    gateway_payment_id TEXT,
    gateway_installment_id TEXT,
    pix_qr_code TEXT,
    pix_copy_paste TEXT,
    pix_expires_at TEXT,
    idempotency_key TEXT NOT NULL UNIQUE,
    fingerprint TEXT NOT NULL,
    created_at TEXT NOT NULL,
    paid_at TEXT,
    CHECK (immortal_tier = 'none' OR message IS NOT NULL),
    CHECK (method = 'credit_card' OR installments = 1),
    CHECK ((pix_qr_code IS NULL) = (pix_copy_paste IS NULL) AND (pix_qr_code IS NULL) = (pix_expires_at IS NULL))
) STRICT;

CREATE INDEX orders_gateway_payment ON orders (gateway_payment_id) WHERE gateway_payment_id IS NOT NULL;
CREATE INDEX orders_gateway_installment ON orders (gateway_installment_id) WHERE gateway_installment_id IS NOT NULL;
CREATE INDEX orders_status ON orders (status);

CREATE TABLE order_lines (
    order_id TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    item_id TEXT NOT NULL,
    item_name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    price_cents INTEGER NOT NULL CHECK (price_cents > 0),
    PRIMARY KEY (order_id, position),
    UNIQUE (order_id, item_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE order_tokens (
    token_hash TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX order_tokens_order ON order_tokens (order_id);

CREATE TABLE webhook_events (
    event_id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    payment_id TEXT,
    received_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE mural_entries (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL UNIQUE REFERENCES orders (id) ON DELETE CASCADE,
    hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
    published_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE email_outbox (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('couple_alert', 'guest_receipt')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sent_at TEXT,
    UNIQUE (order_id, kind)
) STRICT, WITHOUT ROWID;

CREATE INDEX email_outbox_due ON email_outbox (next_attempt_at) WHERE status = 'pending';
