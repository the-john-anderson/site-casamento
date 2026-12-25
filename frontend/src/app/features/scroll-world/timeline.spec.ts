import { SCENE_GAP } from './geometry';
import {
  BEAT_TARGETS,
  cameraAt,
  coupleAt,
  CUES,
  FINALE_LINE,
  hasParticles,
  lightAt,
  LINE_STARTS,
  lineAt,
  phaseAt,
  progressFromScroll,
  ramp,
  startDistance,
  STILL_PROGRESS,
} from './timeline';

/** A história em mil passos, como numa rolagem lenta. */
const STEPS = Array.from({ length: 1001 }, (_, step) => step / 1000);
const VIEW = 155;

describe('fases e falas', () => {
  it('troca de fase em 33% e 68%', () => {
    expect([0, 0.329, 0.33, 0.679, 0.68, 1].map(phaseAt)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('cada fala tem a sua vez, na ordem, e a última é o título', () => {
    expect(LINE_STARTS.map(lineAt)).toEqual([0, 1, 2, 3, 4, 5, 6, FINALE_LINE]);
    expect(BEAT_TARGETS.map(lineAt)).toEqual([0, 1, 2, 3, 4, 5, 6, FINALE_LINE]);
    expect(BEAT_TARGETS[0]).toBe(0);
    expect(BEAT_TARGETS[FINALE_LINE]).toBe(1);
    expect(lineAt(-1)).toBe(0);
    expect(lineAt(1)).toBe(FINALE_LINE);
  });

  it('as cenas paradas ficam cada uma na sua fase', () => {
    expect(phaseAt(STILL_PROGRESS[1])).toBe(1);
    expect(phaseAt(STILL_PROGRESS[2])).toBe(2);
    expect(phaseAt(STILL_PROGRESS[3])).toBe(3);
  });

  it('só solta partículas do pedido em diante, e nenhuma na caminhada até o altar', () => {
    expect([0, 0.47, CUES.kneel, 0.67, 0.7, 0.8, 1].map(hasParticles)).toEqual([
      false,
      false,
      true,
      true,
      false,
      true,
      true,
    ]);
  });
});

describe('progresso', () => {
  it('vem da rolagem, preso entre 0 e 1', () => {
    expect(progressFromScroll(50, 100, 1000)).toBe(0);
    expect(progressFromScroll(600, 100, 1000)).toBe(0.5);
    expect(progressFromScroll(5000, 100, 1000)).toBe(1);
    expect(progressFromScroll(500, 0, 0)).toBe(0);
  });

  it('ramp mede um trecho', () => {
    expect([0.1, 0.2, 0.3, 0.4, 0.5].map((at) => ramp(at, 0.2, 0.4))).toEqual([
      0,
      0,
      expect.closeTo(0.5) as number,
      1,
      1,
    ]);
  });
});

describe('câmera e luz', () => {
  it('fica parada em cada cena e só anda para a frente', () => {
    expect(cameraAt(0.2)).toBe(0);
    expect(cameraAt(0.6)).toBe(SCENE_GAP);
    expect(cameraAt(1)).toBe(SCENE_GAP * 2);
    const path = STEPS.map(cameraAt);
    expect(path).toEqual([...path].sort((a, b) => a - b));
  });

  it('vai do dia à noite passando pelo pôr do sol, sem salto entre os dois trechos', () => {
    expect(lightAt(0)).toEqual({ from: 'day', to: 'dusk', ratio: 0 });
    expect(lightAt(CUES.yes - 0.001)).toEqual({ from: 'day', to: 'dusk', ratio: 1 });
    expect(lightAt(CUES.yes)).toEqual({ from: 'dusk', to: 'night', ratio: 0 });
    expect(lightAt(1)).toEqual({ from: 'dusk', to: 'night', ratio: 1 });
  });
});

describe('coupleAt', () => {
  it('John entra pela esquerda, Laila pela direita, e os dois se encontram no centro', () => {
    const start = coupleAt(0, VIEW);
    expect(start.john.x).toBe(-startDistance(VIEW));
    expect(start.laila.x).toBe(startDistance(VIEW));
    expect(coupleAt(CUES.meet, VIEW)).toEqual({
      john: { x: -16, pose: 'front', mirrored: false },
      laila: { x: 16, pose: 'front', mirrored: false },
    });
  });

  it('cabe em 360 px de largura do começo ao fim, sem um passar por cima do outro', () => {
    for (const progress of STEPS) {
      const { john, laila } = coupleAt(progress, VIEW);
      expect(john.x - 16).toBeGreaterThanOrEqual(-VIEW / 2 - 1);
      expect(laila.x + 16).toBeLessThanOrEqual(VIEW / 2 + 1);
      expect(laila.x - john.x).toBeGreaterThanOrEqual(32);
    }
  });

  it('a passada acompanha a rolagem e usa os quatro quadros', () => {
    const poses = new Set(
      STEPS.filter((at) => at < CUES.meet).map((at) => coupleAt(at, 384).john.pose),
    );
    expect([...poses].sort()).toEqual(['walk-1', 'walk-2', 'walk-3', 'walk-4']);
  });

  it('Laila vira para o lado de John só quando andam juntos', () => {
    expect(coupleAt(0.4, VIEW).laila.mirrored).toBe(true);
    expect(coupleAt(0.75, VIEW).laila.mirrored).toBe(true);
    expect(coupleAt(0.05, VIEW).laila.mirrored).toBe(false);
    expect(coupleAt(0.6, VIEW).laila.mirrored).toBe(false);
  });

  it.each([
    [0.3, 'hold', 'hold'],
    [0.47, 'front', 'front'],
    [0.485, 'kneel', 'front'],
    [0.5, 'kneel', 'surprised'],
    [0.6, 'kneel', 'cheer'],
    [0.85, 'hold', 'hold'],
    [1, 'cheer', 'cheer'],
  ])('em %d os dois estão em %s e %s', (progress, john, laila) => {
    const couple = coupleAt(progress, VIEW);
    expect([couple.john.pose, couple.laila.pose]).toEqual([john, laila]);
  });
});

describe('startDistance', () => {
  it('não some na tela estreita nem atravessa o monitor', () => {
    expect(startDistance(80)).toBe(40);
    expect(startDistance(384)).toBe(150);
  });
});
