-- Última vez que uma cobrança foi tentada de novo; nulo enquanto só houve a primeira, feita em created_at.
ALTER TABLE orders ADD COLUMN charge_attempted_at TEXT;
