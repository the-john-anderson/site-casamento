import { readFileSync } from 'node:fs';

const css = readFileSync('src/styles/tokens.css', 'utf8');
const colors = new Map(
  Array.from(css.matchAll(/--(md-[\w-]+): (#[\da-f]{6});/g), ({ 1: name = '', 2: hex = '' }) => [
    name,
    hex,
  ]),
);

function luminance(name: string): number {
  const hex = colors.get(name);
  if (!hex) {
    throw new Error(`Cor ausente: ${name}`);
  }
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const SURFACES = [
  'md-surface',
  'md-surface-dim',
  'md-surface-container-lowest',
  'md-surface-container-low',
  'md-surface-container',
  'md-surface-container-high',
  'md-surface-container-highest',
];

describe('contraste dos tokens (WCAG AA)', () => {
  it.each(
    ['primary', 'secondary', 'tertiary', 'error'].flatMap((role) => [
      [`md-on-${role}`, `md-${role}`],
      [`md-on-${role}-container`, `md-${role}-container`],
    ]),
  )('%s sobre %s', (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    'md-on-surface',
    'md-on-surface-variant',
    'md-primary',
    'md-secondary',
    'md-tertiary',
    'md-error',
  ])('%s como texto em todas as superfícies', (text) => {
    for (const surface of SURFACES) {
      expect(contrast(text, surface), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('papel (superfície inversa) e contornos', () => {
    expect(contrast('md-inverse-on-surface', 'md-inverse-surface')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('md-inverse-primary', 'md-inverse-surface')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('md-outline', 'md-surface-container-lowest')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('md-outline', 'md-surface-container-high')).toBeGreaterThanOrEqual(3);
  });
});

describe('camadas', () => {
  it('a tela PRESS START cobre tudo, e as pílulas ficam abaixo dos avisos', () => {
    const layers = Array.from(css.matchAll(/--z-(\w+): (\d+);/g), ({ 1: name = '', 2: level }) => ({
      name,
      level: Number(level),
    }));
    layers.sort((a, b) => a.level - b.level);
    expect(layers.map(({ name }) => name)).toEqual(['sticky', 'pills', 'toast', 'skip', 'gate']);
    expect(new Set(layers.map(({ level }) => level)).size).toBe(layers.length);
  });
});
