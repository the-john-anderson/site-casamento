import { TestBed } from '@angular/core/testing';

import { COUPLE_FRAME, COUPLE_PALETTE } from '../../shared/art/couple-sprites';
import { WORLD } from '../../shared/art/world-palette';
import { TitleScene } from './title-scene';
import { CLOUDS, COUPLE_AT, HOUSES, LAMPS, SCENE } from './title-scene-paths';

describe('cena da tela de título', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(TitleScene);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('é só desenho: o leitor de tela pula', async () => {
    const scene = await render();
    expect(scene.getAttribute('aria-hidden')).toBe('true');
    expect(scene.textContent.trim()).toBe('');
    expect(scene.querySelector('svg')?.getAttribute('focusable')).toBe('false');
  });

  it('mostra a cidade: casas, nuvens e a luz de cada poste', async () => {
    const scene = await render();
    expect(scene.querySelectorAll('.house')).toHaveLength(HOUSES.length);
    expect(scene.querySelectorAll('.cloud')).toHaveLength(CLOUDS.length);
    expect(scene.querySelectorAll('.glow')).toHaveLength(LAMPS.length);
  });

  it('põe John e Laila lado a lado no meio, e os dois piscam', async () => {
    const actors = [...(await render()).querySelectorAll('.actor')];
    expect(actors.map((actor) => actor.getAttribute('transform'))).toEqual([
      `translate(${COUPLE_AT.x} ${COUPLE_AT.y})`,
      `translate(${COUPLE_AT.x + COUPLE_FRAME.width} ${COUPLE_AT.y})`,
    ]);
    expect(COUPLE_AT.x + COUPLE_FRAME.width).toBe(SCENE.width / 2);
    for (const actor of actors) {
      expect(actor.querySelectorAll('.blink > path').length).toBeGreaterThan(0);
    }
  });

  it('cabe o casal inteiro no recorte de um celular em pé', () => {
    // Com `xMidYMax slice`, em 360x740 a altura toda aparece e sobra esta largura no meio.
    const visible = (SCENE.height * 360) / 740;
    expect(COUPLE_AT.x).toBeGreaterThan((SCENE.width - visible) / 2);
    expect(COUPLE_AT.y + COUPLE_FRAME.height).toBeLessThanOrEqual(SCENE.height);
  });

  it('usa só as cores da cidade e dos noivos', async () => {
    const known = new Set<string>([...Object.values(WORLD), ...Object.values(COUPLE_PALETTE)]);
    const used = [...(await render()).querySelectorAll('path')].map(
      (path) => path.getAttribute('fill') ?? path.getAttribute('stroke') ?? 'sem cor',
    );
    expect(used.filter((color) => !known.has(color))).toEqual([]);
  });
});
