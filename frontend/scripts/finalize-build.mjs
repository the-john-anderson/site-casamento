// Passo final do build estático: grava a URL pública nas metatags Open Graph (o WhatsApp exige URL absoluta),
// anuncia no HTML o código da página inicial, confere os arquivos que o nginx espera e se as páginas legais
// dizem a verdade sobre este build.
// As variáveis de ambiente estão descritas em site-config.mjs.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { legal, missingLegal, SITE_URL_PLACEHOLDER, siteUrl } from './site-config.mjs';

const CSR_FALLBACK = 'index.csr.html';
const PRIVACY = 'privacidade/index.html';
const TERMS = 'termos/index.html';
const HOME_PAGES = ['index.html', 'lojinha/index.html', 'mural/index.html'];
const PRERENDERED = [...HOME_PAGES, PRIVACY, TERMS];
/** Seletor do componente da página inicial, que o Angular mantém no JavaScript do build. */
const HOME_MARK = /\[\[["'`]app-home["'`]\]\]/;
const outDir = fileURLToPath(new URL('../dist/poke-mart/browser/', import.meta.url));

const files = (await readdir(outDir, { recursive: true })).map((file) =>
  file.replaceAll('\\', '/'),
);

const missing = [CSR_FALLBACK, ...PRERENDERED].filter((file) => !files.includes(file));
if (missing.length > 0) {
  throw new Error(`O build não gerou: ${missing.join(', ')}.`);
}

const pages = new Map();
for (const file of [PRIVACY, TERMS]) {
  pages.set(file, await readFile(outDir + file, 'utf8'));
}

// O HTML pré-renderizado e o JavaScript precisam dizer o mesmo sobre quem responde pelos dados.
for (const [file, html] of pages) {
  for (const [name, value] of Object.entries(legal)) {
    if (value && !html.includes(value.replaceAll('&', '&amp;'))) {
      throw new Error(
        `${name} não apareceu em ${file}. O "ng build" precisa rodar por scripts/ng-build.mjs ` +
          '("npm run build" já faz isso).',
      );
    }
  }
}
if (missingLegal.length > 0) {
  console.warn(
    `${missingLegal.join(' e ')} sem valor: /privacidade e /termos saem com o aviso de preenchimento.`,
  );
}

const scripts = new Map();
for (const file of files.filter((name) => name.endsWith('.js'))) {
  scripts.set(file, await readFile(outDir + file, 'utf8'));
}

// A página inicial é um pedaço à parte, que o navegador só descobriria depois de baixar e rodar o principal.
// Anunciado no HTML, ele baixa junto, e o PRESS START responde antes.
const homeScripts = [...scripts.keys()].filter((file) => HOME_MARK.test(scripts.get(file)));
if (homeScripts.length !== 1) {
  throw new Error(`Esperava um arquivo com a página inicial e achei ${homeScripts.length}.`);
}
const preloads = new Set(homeScripts);
for (const file of preloads) {
  for (const [, name] of scripts
    .get(file)
    .matchAll(/(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g)) {
    if (!name.startsWith('main-')) {
      preloads.add(name);
    }
  }
}
for (const file of HOME_PAGES) {
  const html = await readFile(outDir + file, 'utf8');
  const links = [...preloads]
    .filter((name) => !html.includes(`rel="modulepreload" href="${name}"`))
    .map((name) => `<link rel="modulepreload" href="${name}">`)
    .join('');
  const [before, after, ...rest] = html.split('</title>');
  if (after === undefined || rest.length > 0) {
    throw new Error(`Não achei onde anunciar o código da página inicial em ${file}.`);
  }
  await writeFile(outDir + file, `${before}</title>${links}${after}`);
}

// A Política de Privacidade promete a lista completa do que o site grava no navegador.
const storageKeys = new Set();
for (const script of scripts.values()) {
  for (const [, key] of script.matchAll(/["'`](pokemart\.[a-z][a-z.-]*)["'`]/g)) {
    storageKeys.add(key);
  }
}
const undeclared = [...storageKeys].filter((key) => !pages.get(PRIVACY).includes(`>${key}<`));
if (storageKeys.size === 0 || undeclared.length > 0) {
  throw new Error(
    storageKeys.size === 0
      ? 'Nenhuma chave "pokemart." encontrada no JavaScript: a conferência de /privacidade parou de funcionar.'
      : `Falta declarar em /privacidade o que o site grava no navegador: ${undeclared.join(', ')}. ` +
          'A lista fica em src/app/features/legal/privacy-tables.ts.',
  );
}

if (siteUrl === SITE_URL_PLACEHOLDER) {
  console.warn(`SITE_URL não definida: as metatags Open Graph seguem com ${SITE_URL_PLACEHOLDER}.`);
} else {
  for (const file of files.filter((name) => name.endsWith('.html'))) {
    const html = await readFile(outDir + file, 'utf8');
    await writeFile(outDir + file, html.replaceAll(SITE_URL_PLACEHOLDER, siteUrl));
  }
}
console.log(`Build final: ${siteUrl} | fallback CSR: ${CSR_FALLBACK}`);
