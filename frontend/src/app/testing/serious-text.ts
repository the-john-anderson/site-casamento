/** Palavras inteiras. `\b` não serve: em JavaScript ele não conhece letra acentuada. */
const WORDS = [
  // Gíria, piada e vocabulário do jogo.
  'treinador|zoeira|esquiva|galera|bora|eita|opa|ops|oba|uhu|partiu|pixels?|poké|hp|xp|nível',
  'level up|game over|chefão|fugiu|na calma|relaxa|tranquilo|empolgação|carinho|desenhad[oa]',
  'falta pouco|falta só|quase lá|caiu|conversando com|pesada demais|caixa da lojinha|notinha',
  'nota fiscal',
  // Assuntos que o site não toca.
  'divórcio|separação|ex|pensão|avó|vó|avô|vovó',
].join('|');

const FORBIDDEN: readonly RegExp[] = [
  /\p{Extended_Pictographic}/u,
  new RegExp(`(?<!\\p{L})(?:${WORDS})(?!\\p{L})`, 'iu'),
  // O parcelamento longo depende da bandeira, mas a tela não avisa: só mostra o que vale.
  /(?<!\p{L})(?:só|somente|apenas|exclusiv\p{L}+)(?!\p{L})[^.]*(?:visa|mastercard|bandeira)/iu,
  /(?:visa|mastercard|bandeira)[^.]*(?<!\p{L})(?:só|somente|apenas|exclusiv\p{L}+)(?!\p{L})/iu,
  /trocamos \d+x/iu,
];

/** O que o texto tem e que nunca pode aparecer onde se fala de dinheiro. O certo é lista vazia. */
export function jokesIn(text: string): readonly string[] {
  return FORBIDDEN.flatMap((pattern) => pattern.exec(text)?.[0] ?? []);
}
