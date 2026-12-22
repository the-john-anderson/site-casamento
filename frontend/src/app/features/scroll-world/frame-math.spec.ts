import {
  actFill,
  approach,
  captionAt,
  coverSource,
  frameAt,
  loadOrder,
  nearest,
  scrollProgress,
} from './frame-math';
import { ACT_RANGES, FRAME_COUNT, frameInAct, frameUrl } from './manifest';
import { planFor } from './network';

const ACTS = [
  { start: 0, end: 23 },
  { start: 24, end: 47 },
  { start: 48, end: 71 },
];

describe('da rolagem ao frame', () => {
  it('segura o progresso entre 0 e 1', () => {
    expect(scrollProgress(-50, 1000)).toBe(0);
    expect(scrollProgress(250, 1000)).toBe(0.25);
    expect(scrollProgress(5000, 1000)).toBe(1);
    expect(scrollProgress(10, 0)).toBe(0);
  });

  it('vai do primeiro ao último frame, sem voltar, e segura o último', () => {
    const frames = Array.from({ length: 101 }, (_, step) => frameAt(step / 100, 72));
    expect(frames[0]).toBe(0);
    expect(frames.at(-1)).toBe(71);
    expect(frameAt(0.9, 72)).toBe(71);
    expect(frames).toEqual([...frames].sort((a, b) => a - b));
    expect(new Set(frames.map(Math.round)).size).toBe(72);
  });

  it('aguenta sequência vazia ou de um frame', () => {
    expect(frameAt(0.5, 0)).toBe(0);
    expect(frameAt(0.5, 1)).toBe(0);
  });
});

describe('atos', () => {
  it('troca a legenda com o ato e dá uma pausa antes do título', () => {
    expect([0, 23, 24, 47].map((frame) => captionAt(frame, ACTS))).toEqual([0, 0, 1, 1]);
    expect(captionAt(48, ACTS)).toBe(-1);
    expect(captionAt(60, ACTS)).toBe(2);
    expect(captionAt(71, ACTS)).toBe(2);
    expect(captionAt(10, [])).toBe(0);
  });

  it('enche cada coração de 0 a 1', () => {
    expect(ACTS.map((act) => actFill(35.5, act))).toEqual([1, 0.5, 0]);
  });
});

describe('suavização', () => {
  function settle(stepMs: number): { frames: number; value: number } {
    let value = 0;
    let frames = 0;
    while (value !== 50 && frames < 1000) {
      const next = approach(value, 50, stepMs, 95, 0.05);
      expect(next).toBeGreaterThan(value);
      expect(next).toBeLessThanOrEqual(50);
      value = next;
      frames += 1;
    }
    return { frames, value };
  }

  it('converge exatamente para o alvo, sem passar dele, em menos de 1 s', () => {
    const { frames, value } = settle(1000 / 60);
    expect(value).toBe(50);
    expect(frames).toBeLessThan(60);
  });

  it('leva o mesmo tempo a 60 e a 120 Hz', () => {
    const slow = settle(1000 / 60).frames / 60;
    const fast = settle(1000 / 120).frames / 120;
    expect(Math.abs(slow - fast)).toBeLessThan(0.03);
  });

  it('não anda sem tempo decorrido', () => {
    expect(approach(10, 50, 0, 95, 0.05)).toBe(10);
    expect(approach(10, 50, -5, 95, 0.05)).toBe(10);
  });
});

describe('ordem de download', () => {
  it('começa pelo frame 0 e cobre todos uma única vez', () => {
    const order = loadOrder(72);
    expect(order[0]).toBe(0);
    expect(order).toHaveLength(72);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 72 }, (_, i) => i));
  });

  it('espalha os primeiros pela história inteira', () => {
    const coarse = loadOrder(72)
      .slice(0, 6)
      .sort((a, b) => a - b);
    const gaps = coarse.slice(1).map((frame, index) => frame - (coarse[index] ?? 0));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(16);
  });

  it('com Economia de dados baixa poucos frames, incluindo o primeiro e o último', () => {
    const order = loadOrder(72, 8);
    expect(order).toHaveLength(10);
    expect(order).toContain(0);
    expect(order).toContain(71);
  });

  it('aguenta sequências minúsculas', () => {
    expect(loadOrder(0)).toEqual([]);
    expect(loadOrder(1)).toEqual([0]);
    expect(loadOrder(2)).toEqual([0, 1]);
  });

  it('acha o vizinho mais próximo', () => {
    expect(nearest(5, [])).toBeNull();
    expect(nearest(5, [0, 4, 8])).toBe(4);
    expect(nearest(6, [8, 4])).toBe(4);
    expect(nearest(70, [0, 64, 71])).toBe(71);
  });
});

describe('enquadramento', () => {
  const art = { width: 960, height: 540 };

  it('no celular corta os lados e mantém o centro', () => {
    const crop = coverSource(art, { width: 720, height: 1352 });
    expect(crop.height).toBeCloseTo(540);
    expect(crop.width).toBeCloseTo(287.6, 0);
    expect(crop.x + crop.width / 2).toBeCloseTo(480);
  });

  it('em tela larga corta em cima e embaixo', () => {
    const crop = coverSource(art, { width: 2560, height: 1000 });
    expect(crop.width).toBeCloseTo(960);
    expect(crop.x).toBeCloseTo(0);
    expect(crop.y + crop.height / 2).toBeCloseTo(270);
  });
});

describe('manifesto publicado', () => {
  it('tem três atos em sequência cobrindo todos os frames', () => {
    expect(ACT_RANGES).toHaveLength(3);
    expect(ACT_RANGES[0]?.start).toBe(0);
    expect(ACT_RANGES[1]?.start).toBe((ACT_RANGES[0]?.end ?? 0) + 1);
    expect(ACT_RANGES[2]?.start).toBe((ACT_RANGES[1]?.end ?? 0) + 1);
    expect(ACT_RANGES[2]?.end).toBe(FRAME_COUNT - 1);
  });

  it('monta o endereço do frame com zeros à esquerda', () => {
    expect(frameUrl(7)).toBe('/assets/scroll-world/frame_007.webp');
    expect(frameInAct(2, 1)).toBe(FRAME_COUNT - 1);
    expect(frameInAct(9, 1)).toBe(0);
  });
});

describe('plano de rede', () => {
  it('economiza com Save-Data e em rede lenta', () => {
    expect(planFor(undefined).stride).toBe(1);
    expect(planFor({ effectiveType: '4g' }).stride).toBe(1);
    expect(planFor({ effectiveType: '3g' }).stride).toBe(2);
    expect(planFor({ effectiveType: 'slow-2g' }).stride).toBe(8);
    expect(planFor({ saveData: true, effectiveType: '4g' })).toEqual({ stride: 8, concurrency: 2 });
  });
});
