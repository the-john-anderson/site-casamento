import { type APIResponse, expect, test } from '@playwright/test';

/** Superfície HTTP como o convidado a recebe, já depois do nginx: cabeçalhos, CORS e cookies. */
const PAGES = ['/', '/lojinha', '/mural', '/mochila', '/privacidade', '/termos', '/nao-existe'];
const API = ['/api/catalog', '/api/mural', '/api/nao-existe'];
const ASSETS = ['/assets/og-image.png', '/favicon.svg'];
const FOREIGN_ORIGIN = 'https://golpe.example';
const ONE_YEAR_IN_SECONDS = 31_536_000;

/** Pedido válido, com o CPF de teste público. */
const ORDER = {
  immortal_tier: 'none',
  message: null,
  nickname: null,
  privacy_version: '2026-12-24',
  lines: [{ item_id: 'ima-de-geladeira', amount: '30.00' }],
  payer: { full_name: 'Maria de Teste', cpf: '52998224725', email: 'maria@example.com' },
  payment: { method: 'pix' },
};

const FIXED_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

function contentSecurityPolicy(response: APIResponse): ReadonlyMap<string, readonly string[]> {
  const policy = response.headers()['content-security-policy'] ?? '';
  return new Map(
    policy.split(';').map((directive) => {
      const [name = '', ...sources] = directive.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}

function corsHeaders(response: APIResponse): readonly string[] {
  return Object.keys(response.headers()).filter((name) => name.startsWith('access-control-'));
}

for (const path of [...PAGES, ...API, ...ASSETS]) {
  test(`${path} sai com os cabeçalhos de segurança, uma vez cada`, async ({ request }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(path === '/api/nao-existe' ? 404 : 200);
    expect(response.headers()).toMatchObject(FIXED_HEADERS);

    const [, maxAge = '0'] =
      /^max-age=(\d+); includeSubDomains$/.exec(
        response.headers()['strict-transport-security'] ?? '',
      ) ?? [];
    expect(Number(maxAge)).toBeGreaterThanOrEqual(ONE_YEAR_IN_SECONDS);
    expect(response.headers()['permissions-policy']).toContain('camera=()');
    expect(response.headers()['permissions-policy']).toContain('geolocation=()');

    const csp = contentSecurityPolicy(response);
    expect(csp.get('default-src')).toEqual(["'none'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    const scriptSrc = csp.get('script-src') ?? [];
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc.length).toBeGreaterThanOrEqual(2);
    for (const source of scriptSrc) {
      expect(source).toMatch(/^'(self|sha256-[\w+/=]+)'$/);
    }
    const sources = [...csp.values()].flat();
    expect(sources).not.toContain("'unsafe-eval'");
    expect(sources).not.toContain('blob:');
    expect(sources.filter((source) => /^https?:|\*/.test(source))).toEqual([]);
    expect(csp.get('connect-src')).toEqual(["'self'"]);
    expect(csp.get('worker-src')).toEqual(["'self'"]);

    const names = response.headersArray().map(({ name }) => name.toLowerCase());
    const guarded = [
      ...Object.keys(FIXED_HEADERS),
      'content-security-policy',
      'strict-transport-security',
      'permissions-policy',
    ];
    expect(names.filter((name) => guarded.includes(name)).sort()).toEqual(guarded.sort());
    // Versão do servidor ajuda só quem procura falha conhecida.
    expect(response.headers()['server']).toBe('nginx');
    expect(names).not.toContain('x-powered-by');
    expect(names).not.toContain('set-cookie');
  });
}

for (const path of PAGES) {
  test(`${path} é revalidada a cada visita e proíbe intermediário de reescrever a página`, async ({
    request,
  }) => {
    const response = await request.get(path);
    expect(response.headers()['content-type']).toContain('text/html');
    const directives = (response.headers()['cache-control'] ?? '').split(',').map((d) => d.trim());
    expect(directives.sort()).toEqual(['no-cache', 'no-transform']);
  });
}

test('outro site não consegue ler nem escrever na API', async ({ request }) => {
  for (const path of API) {
    const response = await request.get(path, { headers: { Origin: FOREIGN_ORIGIN } });
    expect(corsHeaders(response)).toEqual([]);
  }
  for (const [method, path] of [
    ['POST', '/api/orders'],
    ['PATCH', '/api/admin/mural/0198a5b2-2222-7000-8000-000000000001'],
    ['DELETE', '/api/admin/orders/0198a5b2-1111-7000-8000-000000000001/personal-data'],
  ] as const) {
    const preflight = await request.fetch(path, {
      method: 'OPTIONS',
      headers: {
        Origin: FOREIGN_ORIGIN,
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': 'content-type,idempotency-key',
      },
    });
    expect(corsHeaders(preflight)).toEqual([]);
  }
});

test('o único cookie do site é o do pedido, fechado para scripts e para outros sites', async ({
  request,
}) => {
  const created = await request.post('/api/orders', {
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    data: ORDER,
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { readonly id: string };
  const cookies = created.headersArray().filter(({ name }) => name.toLowerCase() === 'set-cookie');
  expect(cookies).toHaveLength(1);
  const attributes = (cookies[0]?.value ?? '').split(';').map((part) => part.trim().toLowerCase());
  expect(attributes[0]).toMatch(/^order_token=.{32,}$/);
  expect(attributes).toEqual(
    expect.arrayContaining(['httponly', 'samesite=strict', `path=/api/orders/${id}`]),
  );
});

test('sem o cookie do pedido, ninguém lê o pedido de outra pessoa', async ({
  playwright,
  baseURL,
}) => {
  const options = baseURL === undefined ? {} : { baseURL };
  const owner = await playwright.request.newContext(options);
  const stranger = await playwright.request.newContext(options);
  const created = await owner.post('/api/orders', {
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    data: ORDER,
  });
  const { id } = (await created.json()) as { readonly id: string };
  expect((await owner.get(`/api/orders/${id}`)).status()).toBe(200);
  expect((await stranger.get(`/api/orders/${id}`)).status()).toBe(404);
  await Promise.all([owner.dispose(), stranger.dispose()]);
});
