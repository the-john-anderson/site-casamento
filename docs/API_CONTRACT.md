# Contrato da API — Poké Mart de Casamento

Fonte da verdade entre `backend/` e `frontend/`. Base: mesma origem, prefixo `/api`.

## Convenções

- **Dinheiro**: sempre string decimal com 2 casas e ponto (`"50.00"`). Nunca número JSON. Regex `^\d{1,7}\.\d{2}$`.
- **Datas**: ISO 8601 em UTC com `Z`. **IDs**: UUIDv7. **JSON**: `snake_case`, campos extras rejeitados.
- **Erros**: `application/problem+json` (RFC 9457): `type`, `title`, `status`, `detail`, `instance`, `request_id`,
  `trace_id`, e opcionalmente `errors: [{ "field": "payer.cpf", "message": "..." }]` em 422 e `"not_charged": true`
  em `POST /api/orders` (veja lá).
  `type` é estável: `urn:pokemart:error:<slug>`. `detail` é em pt-BR e pode ser mostrado ao convidado.
  O valor recebido nunca é ecoado (pode ser CPF ou cartão).
- **Slugs**: `validation` 422, `unknown-item` 422, `message-rejected` 422, `immortal-needs-message` 422,
  `below-floor` 422, `above-limit` 422, `installments-invalid` 422, `idempotency-key-missing` 400,
  `idempotency-conflict` 409, `payment-declined` 402, `payment-unavailable` 503, `rate-limited` 429 (+ `Retry-After`),
  `payload-too-large` 413, `not-found` 404, `method-not-allowed` 405 (+ `Allow`), `unauthorized` 401,
  `forbidden` 403, `internal` 500.
- Toda resposta leva `X-Request-ID`.

## `GET /api/health` e `GET /api/ready`

`{ "status": "ok" }`. `ready` verifica o banco (503 se falhar).

## `GET /api/catalog`

```jsonc
{
  "categories": [{ "id": "sala", "name": "Sala & Entretenimento", "tagline": "..." }],
  "items": [{
    "id": "sofa-soneca", "category_id": "sala", "name": "...", "description": "...",
    "price": "3200.00", "sprite": "sofa-soneca.webp",
    "captions": [{ "min_percent": 1, "text": "..." }],   // crescente; vale a maior faixa <= percentual
    "overkill_caption": "...",                           // piada secreta para > 100%
    "upsell": false                                       // true: R$ 30–50, oferecido antes do checkout
  }],
  "chips": [{ "id": "basica", "label": "Cota Básica", "percent": 10 }],
  "default_percent": 35,
  "immortal_tiers": [{ "id": "gold", "name": "Recado Imortal Dourado", "price": "50.00", "description": "..." }],
  "limits": { "message_max_length": 280, "nickname_max_length": 40, "max_lines": 20, "max_order_total": "50000.00" },
  "payment": {                                            // vem do adapter ativo do PaymentGateway
    "methods": ["pix", "credit_card"],
    "min_charge": "5.00", "min_installment": "5.00",
    "max_installments": 21,                               // Visa e Mastercard
    "max_installments_other_brands": 12,                  // as demais; nunca maior que max_installments
    "sandbox": true                                       // true: UI mostra "simular pagamento"
  }
}
```

Percentual é conceito de UI: o pedido envia **valor** em R$. O backend recalcula o percentual a partir do preço.
O arquivo `backend/data/catalog.json` contém `categories`, `items`, `chips`, `default_percent` e `immortal_tiers`;
`limits` vem da configuração e `payment` vem do gateway ativo.

O parcelamento não tem juros. O servidor confere a bandeira pelo número do cartão e recusa com `installments-invalid`,
antes de cobrar, mais parcelas do que ela aceita. A Elo conta como outra bandeira mesmo quando o número começa com 4.

## `POST /api/orders`

Header obrigatório `Idempotency-Key: <uuid>`. Mesma chave + mesmo corpo devolve o mesmo pedido, sem nova cobrança.
Mesma chave + corpo diferente: 409.

```jsonc
{
  "nickname": "Tia do Pavê",                    // público no mural, 1–40
  "message": "Felicidades!",                    // opcional (null), 1–280, sem links
  "immortal_tier": "none",                      // none | gold | legendary; != none exige message
  "lines": [{ "item_id": "sofa-soneca", "amount": "320.00" }],  // 1–20, item_id único, amount >= 0.01
  "payer": { "full_name": "...", "cpf": "00000000000", "email": "..." },  // fiscal, nunca público
  "payment": { "method": "pix" }
  // ou
  // "payment": { "method": "credit_card", "installments": 3,
  //   "card": { "holder_name": "...", "number": "...", "expiry_month": "05", "expiry_year": "2030", "cvv": "..." },
  //   "billing": { "postal_code": "00000000", "address_number": "123", "phone": "11999999999" } }
}
```

`201` devolve `OrderView` e define o cookie `order_token` (`HttpOnly; SameSite=Strict; Path=/api/orders/{id}`,
`Secure` em produção). O cookie é a única credencial para acompanhar o pedido: sem ele, `404`.

### `OrderView`

```jsonc
{
  "id": "0198...", "status": "pending",         // pending | paid | declined | expired | refunded
  "total": "370.00", "gifts_total": "320.00", "immortal_total": "50.00",
  "method": "pix", "installments": 1,
  "lines": [{ "item_id": "...", "name": "...", "amount": "320.00", "overkill": false }],
  "immortal_tier": "gold",
  "pix": { "qr_code_base64": "...", "copy_paste": "...", "expires_at": "..." },  // null se cartão, pago ou indisponível
  "created_at": "...", "paid_at": null
}
```

O pedido só vira `paid` pelo **webhook**, inclusive no cartão. Cartão recusado de imediato: `402`.
Tempo esgotado ao falar com o gateway é ambíguo: o pedido segue `pending` e **nunca** é cobrado de novo.

`429 rate-limited` tem duas origens. O limite por IP responde antes de ler o pedido. O freio de cartões recusados vale para
o site inteiro: depois de muitas recusas em pouco tempo, novas cobranças no cartão são recusadas sem falar com o gateway,
o `detail` sugere o Pix e a mesma chave pode ser cobrada depois. Pix e repetições de pedidos já cobrados ou recusados não
passam por ele. Só contam recusas da própria cobrança, não as dos dados do pagador. Nos dois casos este envio não cobrou
nada, mas um envio anterior da mesma chave pode ter cobrado: quem diz é o `not_charged`.

`"not_charged": true` no erro quer dizer que o servidor tem certeza de que nem este envio nem o pedido desta chave foram
cobrados: o cliente pode trocar de chave sem risco de pagar duas vezes. **Ausente quer dizer "não se sabe"**; nunca vem
`false`. Aparece em:

- `503 payment-unavailable`, quando a cobrança não chegou ao gateway ou foi recusada por ele sem ser criada;
- `429 rate-limited` do freio de cartões, sempre;
- `429 rate-limited` do limite de pedidos por IP, quando a chave é válida e o servidor não tem com ela nenhum pedido
  cobrado, em andamento ou incerto. O limite geral de chamadas não consulta o pedido e nunca traz o campo.

Erros gerados pelo nginx ou pela Cloudflare nunca trazem o campo. Mesmo com `not_charged`, a chave continua presa ao corpo
original: outro corpo com ela responde `409`, então a compra alterada precisa de uma chave nova.

## `GET /api/orders/{id}`

`OrderView` (cookie). Usado no fallback de polling (a cada 3 s) e ao recarregar a tela.

Pix `pending` com `pix: null` é um QR Code que o gateway não entregou a tempo. Nesse caso o `GET` responde na hora, sem
esperar o gateway, e dispara em segundo plano uma nova consulta (no máximo uma por pedido a cada 10 s; nunca outra
cobrança). O código aparece em um `GET` seguinte. O SSE não avisa dessa chegada, porque o status não muda: enquanto
`pix` for `null`, o cliente mantém o polling mesmo com o SSE aberto.

## `GET /api/orders/{id}/events`

SSE (cookie). Emite `event: status` com `data: {"status":"pending"}` ao conectar e a cada mudança; comentário
`: ping` a cada 15 s; encerra depois de emitir estado final (`paid`, `declined`, `expired`, `refunded`).
Headers `Cache-Control: no-store` e `X-Accel-Buffering: no`.

## `GET /api/mural?before=<uuid>&limit=<1..50, padrão 20>`

```jsonc
{
  "hall_of_fame": [MuralEntry],   // todos os gold e legendary, legendary primeiro, sem limite; vazio quando há `before`
  "entries": [MuralEntry],        // tier none, mais recentes primeiro
  "next_before": "uuid|null"
}
// MuralEntry: { "id", "nickname", "message", "item_names": ["..."], "tier": "none|gold|legendary", "published_at" }
```

`id` é próprio do mural (não é o do pedido). Só aparece recado de pedido pago, com mensagem e não oculto.
**Nunca** há valor nem percentual.

## `POST /api/webhooks/asaas`

Header `asaas-access-token` comparado em tempo constante (401 se errado). Idempotente por `event.id`; o efeito é
idempotente por pedido. Responde sempre `200 {"received": true}` depois de persistir, inclusive para eventos
desconhecidos ou sem pedido correspondente (senão a fila do Asaas pausa).

| Evento | Efeito |
| --- | --- |
| `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED` | `pending`/`expired`/`declined` → `paid`; publica o recado; enfileira e-mails |
| `PAYMENT_OVERDUE`, `PAYMENT_DELETED` | `pending` → `expired` |
| `PAYMENT_REPROVED_BY_RISK_ANALYSIS`, `PAYMENT_CREDIT_CARD_CAPTURE_REFUSED` | `pending` → `declined` |
| `PAYMENT_REFUNDED`, `PAYMENT_CHARGEBACK_REQUESTED` | → `refunded` (final); tira o recado do mural |

Correlação por `payment.externalReference` (id do pedido) e, se faltar, por `payment.id` ou `payment.installment`.
Valor divergente do esperado não confirma: registra alerta. No parcelado, cada parcela gera evento próprio.

`refunded` é final mesmo quando o casal ganha a contestação do cartão: o `PAYMENT_CONFIRMED` ou `PAYMENT_RECEIVED` que o
Asaas manda em seguida não muda o pedido, só registra um aviso no log. Estorno parcial (`PAYMENT_PARTIALLY_REFUNDED`) não
tem efeito. Nos dois casos vale o extrato do Asaas.

## Admin (`/api/admin/*`)

Exige `Cf-Access-Jwt-Assertion` válido (RS256, `iss`, `aud`, `exp`). Sem token ou inválido: 401.

- `GET /api/admin/summary` → `{ "paid_total", "gifts_total", "immortal_total", "paid_orders", "pending_orders",
  "refunded_orders", "items": [{ "item_id", "name", "total", "contributions" }] }`. Os totais somam o valor bruto dos
  pedidos `paid`: não descontam taxas nem estornos parciais
- `GET /api/admin/orders?before=&limit=` → `{ "orders": [{ "id", "status", "nickname", "payer_name", "payer_email",
  "message", "immortal_tier", "total", "method", "installments", "lines": [{ "item_id", "name", "amount",
  "percent": "10.00" }], "created_at", "paid_at" }], "next_before" }`
- `GET /api/admin/mural?before=&limit=` → `{ "entries": [MuralEntry + { "hidden": bool, "order_id" }], "next_before" }`
- `PATCH /api/admin/mural/{id}` `{ "hidden": true }` → a entrada atualizada

## Só com gateway mock (`404` caso contrário)

`POST /api/dev/orders/{id}/confirm` → `204`. O cookie `order_token` tem `Path=/api/orders/{id}` e não chega aqui;
por isso a rota só é montada com `PAYMENT_PROVIDER=mock`, que é recusado na inicialização em produção.
Simula o webhook pelo mesmo caso de uso.
