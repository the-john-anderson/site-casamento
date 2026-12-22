// Passo final do build estático: grava a URL pública nas metatags Open Graph
// (o WhatsApp exige URL absoluta) e confere os arquivos que o nginx espera.
// Uso: SITE_URL=https://meu-dominio npm run build
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const PLACEHOLDER = 'https://example.invalid';
const CSR_FALLBACK = 'index.csr.html';
const PRERENDERED = ['index.html', 'lojinha/index.html', 'mural/index.html'];
const outDir = fileURLToPath(new URL('../dist/poke-mart/browser/', import.meta.url));

function readSiteUrl() {
  const raw = process.env.SITE_URL || PLACEHOLDER;
  const url = URL.parse(raw);
  const isOriginOnly = url?.pathname === '/' && !url.search && !url.hash && !url.username;
  if (!url || !['http:', 'https:'].includes(url.protocol) || !isOriginOnly) {
    throw new Error(
      `SITE_URL deve ser só a origem, como https://exemplo.com (recebido: "${raw}").`,
    );
  }
  return url.origin;
}

const siteUrl = readSiteUrl();
const files = (await readdir(outDir, { recursive: true })).map((file) =>
  file.replaceAll('\\', '/'),
);

const missing = [...PRERENDERED, CSR_FALLBACK].filter((file) => !files.includes(file));
if (missing.length > 0) {
  throw new Error(`O build não gerou: ${missing.join(', ')}.`);
}

if (siteUrl === PLACEHOLDER) {
  console.warn(`SITE_URL não definida: as metatags Open Graph seguem com ${PLACEHOLDER}.`);
} else {
  for (const file of files.filter((name) => name.endsWith('.html'))) {
    const html = await readFile(outDir + file, 'utf8');
    await writeFile(outDir + file, html.replaceAll(PLACEHOLDER, siteUrl));
  }
}
console.log(`Build final: ${siteUrl} | fallback CSR: ${CSR_FALLBACK}`);
