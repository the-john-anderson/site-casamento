// Configuração do build, lida do ambiente e conferida antes de compilar:
//   SITE_URL                    origem pública do site, gravada nas metatags Open Graph
//   LEGAL_CONTROLLER_NAME       quem responde pelos dados pessoais (/privacidade e /termos)
//   LEGAL_CONTROLLER_DOCUMENT   CNPJ de quem responde, opcional
//   LEGAL_CONTACT_EMAIL         canal de atendimento de quem quer exercer seus direitos
export const SITE_URL_PLACEHOLDER = 'https://example.invalid';

const MAX_LENGTH = 200;
const EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"'.]{2,}$/u;
// O CNPJ pode ter letras desde julho de 2026.
const CNPJ = /^([\dA-Z]{2})\.?([\dA-Z]{3})\.?([\dA-Z]{3})\/?([\dA-Z]{4})-?(\d{2})$/;

function readSiteUrl() {
  const raw = process.env.SITE_URL || SITE_URL_PLACEHOLDER;
  const url = URL.parse(raw);
  const isOriginOnly = url?.pathname === '/' && !url.search && !url.hash && !url.username;
  if (!url || !['http:', 'https:'].includes(url.protocol) || !isOriginOnly) {
    throw new Error(
      `SITE_URL deve ser só a origem, como https://exemplo.com (recebido: "${raw}").`,
    );
  }
  return url.origin;
}

function readLine(name) {
  const value = (process.env[name] ?? '').trim();
  if (value.length > MAX_LENGTH || /[\p{Cc}<>]/u.test(value)) {
    throw new Error(`${name} deve ter uma linha só, sem "<" nem ">", e até ${MAX_LENGTH} letras.`);
  }
  return value;
}

function readEmail(name) {
  const value = readLine(name);
  if (value && !EMAIL.test(value)) {
    throw new Error(`${name} deve ser um endereço de e-mail, como privacidade@exemplo.com.`);
  }
  return value;
}

function readCnpj(name) {
  const value = readLine(name).toUpperCase();
  if (!value) return '';
  const [, ...groups] = CNPJ.exec(value) ?? [];
  if (groups.length === 0) {
    throw new Error(
      `${name} deve ser um CNPJ. Ele fica público no site: não use CPF. Sem CNPJ, deixe em branco.`,
    );
  }
  const [root1, root2, root3, branch, digits] = groups;
  return `${root1}.${root2}.${root3}/${branch}-${digits}`;
}

export const siteUrl = readSiteUrl();

/** Constantes gravadas no JavaScript pelo `define` do Angular. Vazio = falta preencher. */
export const legal = {
  LEGAL_CONTROLLER_NAME: readLine('LEGAL_CONTROLLER_NAME'),
  LEGAL_CONTROLLER_DOCUMENT: readCnpj('LEGAL_CONTROLLER_DOCUMENT'),
  LEGAL_CONTACT_EMAIL: readEmail('LEGAL_CONTACT_EMAIL'),
};

const REQUIRED = ['LEGAL_CONTROLLER_NAME', 'LEGAL_CONTACT_EMAIL'];
export const missingLegal = REQUIRED.filter((name) => !legal[name]);

// Endereço https é site no ar: sem dizer quem responde pelos dados, ele não pode sair (LGPD, art. 9º, III e IV).
if (
  missingLegal.length > 0 &&
  siteUrl !== SITE_URL_PLACEHOLDER &&
  URL.parse(siteUrl)?.protocol === 'https:'
) {
  throw new Error(
    `Defina ${missingLegal.join(' e ')} antes de publicar ${siteUrl}: /privacidade precisa dizer quem ` +
      'responde pelos dados e como falar com essa pessoa. Veja docs/DEPLOY.md.',
  );
}
