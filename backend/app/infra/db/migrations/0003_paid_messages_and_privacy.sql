-- Recado opcional em três níveis pagos, apelido opcional, aceite dos termos e anonimização (LGPD).
-- O SQLite não muda CHECK nem NOT NULL, então a tabela é refeita. As migrações rodam com as chaves estrangeiras
-- desligadas (app/infra/db/migrator.py): com elas ligadas, o DROP apagaria em cascata itens, tokens, mural e e-mails.
CREATE TABLE orders_new (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'declined', 'expired', 'refunded')),
    charge_state TEXT NOT NULL CHECK (charge_state IN ('in_flight', 'created', 'ambiguous', 'not_charged')),
    nickname TEXT,
    message TEXT,
    immortal_tier TEXT NOT NULL CHECK (immortal_tier IN ('none', 'common', 'gold', 'legendary')),
    gifts_cents INTEGER NOT NULL CHECK (gifts_cents > 0),
    immortal_cents INTEGER NOT NULL CHECK (immortal_cents >= 0),
    method TEXT NOT NULL CHECK (method IN ('pix', 'credit_card')),
    installments INTEGER NOT NULL CHECK (installments BETWEEN 1 AND 21),
    payer_name TEXT,
    payer_email TEXT,
    gateway_payment_id TEXT,
    gateway_installment_id TEXT,
    pix_qr_code TEXT,
    pix_copy_paste TEXT,
    pix_expires_at TEXT,
    idempotency_key TEXT NOT NULL UNIQUE,
    fingerprint TEXT NOT NULL,
    created_at TEXT NOT NULL,
    paid_at TEXT,
    charge_attempted_at TEXT,
    privacy_version TEXT,
    privacy_accepted_at TEXT,
    anonymized_at TEXT,
    CHECK (immortal_tier <> 'none' OR (message IS NULL AND nickname IS NULL)),
    CHECK (immortal_tier = 'none' OR message IS NOT NULL OR anonymized_at IS NOT NULL),
    CHECK ((privacy_version IS NULL) = (privacy_accepted_at IS NULL)),
    CHECK ((payer_name IS NULL) = (anonymized_at IS NOT NULL) AND (payer_email IS NULL) = (anonymized_at IS NOT NULL)),
    CHECK (anonymized_at IS NULL OR (nickname IS NULL AND message IS NULL AND pix_qr_code IS NULL AND fingerprint = '')),
    CHECK (method = 'credit_card' OR installments = 1),
    CHECK ((pix_qr_code IS NULL) = (pix_copy_paste IS NULL) AND (pix_qr_code IS NULL) = (pix_expires_at IS NULL))
) STRICT;

-- O recado comum era de graça: vira o nível "common" sem custo. Pedido sem recado não precisa guardar o apelido, e o
-- código Pix, que ocupa alguns kB, só serve enquanto o pedido espera o pagamento.
INSERT INTO orders_new (
    id, status, charge_state, nickname, message, immortal_tier, gifts_cents, immortal_cents, method, installments,
    payer_name, payer_email, gateway_payment_id, gateway_installment_id, pix_qr_code, pix_copy_paste, pix_expires_at,
    idempotency_key, fingerprint, created_at, paid_at, charge_attempted_at
)
SELECT
    id, status, charge_state, CASE WHEN message IS NOT NULL THEN nickname END, message,
    CASE WHEN immortal_tier = 'none' AND message IS NOT NULL THEN 'common' ELSE immortal_tier END,
    gifts_cents, immortal_cents, method, installments,
    payer_name, payer_email, gateway_payment_id, gateway_installment_id,
    CASE WHEN status = 'pending' THEN pix_qr_code END,
    CASE WHEN status = 'pending' THEN pix_copy_paste END,
    CASE WHEN status = 'pending' THEN pix_expires_at END,
    idempotency_key, fingerprint, created_at, paid_at, charge_attempted_at
FROM orders;

DROP TABLE orders;
ALTER TABLE orders_new RENAME TO orders;

CREATE INDEX orders_gateway_payment ON orders (gateway_payment_id) WHERE gateway_payment_id IS NOT NULL;
CREATE INDEX orders_gateway_installment ON orders (gateway_installment_id) WHERE gateway_installment_id IS NOT NULL;
CREATE INDEX orders_status ON orders (status);

-- Dois presentes mudaram de nome no catálogo, e o mural mostra o nome gravado na hora do pedido.
UPDATE order_lines SET item_name = 'Teclado Mecânico Acorda-Vizinho (Switch Azul)' WHERE item_id = 'teclado-barulhento';
UPDATE order_lines SET item_name = 'Lava-Louças, a Juíza de Paz da Pia' WHERE item_id = 'lava-loucas';
