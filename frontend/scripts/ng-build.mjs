// `ng build` com os dados de quem responde pelo site gravados como constantes (`define`). Assim o HTML
// pré-renderizado e o JavaScript dizem o mesmo, e o hash dos arquivos muda quando esses dados mudam.
// Uso: SITE_URL=https://meu-dominio LEGAL_CONTROLLER_NAME="..." LEGAL_CONTACT_EMAIL=... npm run build
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { legal } from './site-config.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const ng = fileURLToPath(new URL('../node_modules/@angular/cli/bin/ng.js', import.meta.url));
const defines = Object.entries(legal).flatMap(([name, value]) => [
  '--define',
  `${name}=${JSON.stringify(value)}`,
]);

const { status, error } = spawnSync(process.execPath, [ng, 'build', ...defines], {
  cwd: root,
  stdio: 'inherit',
});
if (error) throw error;
process.exitCode = status ?? 1;
