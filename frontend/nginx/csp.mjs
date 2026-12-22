// Gera o cabeçalho CSP a partir do HTML final: cada script inline vira um hash SHA-256, sem 'unsafe-inline'.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [, , siteDir, outputFile] = process.argv;
if (!siteDir || !outputFile) {
  throw new Error('Uso: node csp.mjs <pasta-do-site> <arquivo-de-saida>');
}

const hash = (source) => `'sha256-${createHash('sha256').update(source, 'utf8').digest('base64')}'`;
const scripts = new Set();

const files = (await readdir(siteDir, { recursive: true })).filter((name) => name.endsWith('.html'));
if (files.length === 0) {
  throw new Error(`Nenhum HTML encontrado em ${siteDir}`);
}
for (const name of files) {
  const html = await readFile(join(siteDir, name), 'utf8');
  const markup = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const [, attributes, body] of markup.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\ssrc\s*=/i.test(attributes) || /type\s*=\s*["']?application\/(ld\+)?json/i.test(attributes)) continue;
    if (body.length > 0) scripts.add(hash(body));
  }
  const withoutScripts = markup.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  if (/<[^>]+\son[a-z]+\s*=\s*["']/i.test(withoutScripts)) {
    throw new Error(`${name} tem um atributo on*= inline, que a CSP bloquearia. Remova-o do build.`);
  }
}

const policy = [
  "default-src 'none'",
  "base-uri 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // blob: e data: atendem aos frames decodificados e ao QR Code do Pix.
  "img-src 'self' data: blob:",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  ["script-src 'self'", ...[...scripts].sort()].join(' '),
  // O Angular injeta os estilos dos componentes em <style>; numa página estática não há como usar nonce.
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self'",
].join('; ');

await writeFile(outputFile, `add_header Content-Security-Policy "${policy}" always;\n`);
console.log(`CSP gerada: ${files.length} HTML, ${scripts.size} script(s) inline.`);
