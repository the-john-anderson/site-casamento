// Instala os hooks do Git a partir de frontend/, já que o .git fica na pasta de cima.
// Não faz nada no CI, no Docker (sem .git) nem em `npm ci --omit=dev` (sem husky).
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

if (!process.env.CI && existsSync(`${repoRoot}.git`)) {
  const husky = await import('husky').catch((error) => {
    if (error.code === 'ERR_MODULE_NOT_FOUND') return null;
    throw error;
  });
  if (husky) {
    process.chdir(repoRoot);
    const problem = husky.default('frontend/.husky');
    if (problem) console.warn(`husky: ${problem}`);
  }
}
