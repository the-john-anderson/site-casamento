import { canvasBox, feetLine, fitViewport } from './viewport';

const SCREENS = [
  { name: '360x740 @3', width: 1080, height: 2220, dpr: 3 },
  { name: '390x844 @3', width: 1170, height: 2532, dpr: 3 },
  { name: '1280x800', width: 1280, height: 800, dpr: 1 },
  { name: '1920x1080', width: 1920, height: 1080, dpr: 1 },
  { name: '412x915 @2.625', width: 1082, height: 2402, dpr: 2.625 },
];

describe('fitViewport', () => {
  it.each(SCREENS)('cobre $name com pixels inteiros', ({ width, height, dpr }) => {
    const viewport = fitViewport(width, height);
    expect(Number.isInteger(viewport.scale)).toBe(true);
    expect(viewport.width * viewport.scale).toBeGreaterThanOrEqual(width);
    expect(viewport.height * viewport.scale).toBeGreaterThanOrEqual(height);
    // Sobra menos de um pixel do jogo: o resto da tela é todo da cena.
    expect(viewport.width * viewport.scale - width).toBeLessThan(viewport.scale);

    const box = canvasBox(viewport, dpr);
    expect((box.widthPx * dpr) / viewport.width).toBeCloseTo(viewport.scale);
    expect((box.heightPx * dpr) / viewport.height).toBeCloseTo(viewport.scale);
  });

  it('usa o buffer de 384x216 na tela 16:9 e mostra mais altura com a tela em pé', () => {
    expect(fitViewport(1920, 1080)).toEqual({ scale: 5, width: 384, height: 216 });
    expect(fitViewport(1080, 2220)).toEqual({ scale: 7, width: 155, height: 318 });
  });

  it('não quebra com o palco ainda sem tamanho', () => {
    expect(fitViewport(0, 0)).toEqual({ scale: 1, width: 1, height: 1 });
    expect(canvasBox({ scale: 1, width: 1, height: 1 }, 0)).toEqual({ widthPx: 1, heightPx: 1 });
  });
});

describe('feetLine', () => {
  it('sobe os noivos com a tela em pé, onde a fala e o dock ficam embaixo', () => {
    expect(feetLine(384, 216)).toBe(162);
    expect(feetLine(155, 318)).toBe(205);
  });

  it('sobe também no celular deitado, sem mexer na tela em pé', () => {
    expect(feetLine(362, 168, true)).toBe(101);
    expect(feetLine(155, 318, true)).toBe(205);
  });
});
