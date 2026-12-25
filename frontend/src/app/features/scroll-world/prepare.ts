import { type Scene } from './world/scene';

/** Fatia de trabalho por vez, em milissegundos, onde o navegador não diz quanto tempo sobra. */
const SLICE = 6;
const PAUSE = 30;

/**
 * Assa o resto da arte nas horas vagas, em fatias curtas para não travar o toque no PRESS START.
 * Devolve o cancelamento.
 */
export function whenIdle(scene: Pick<Scene, 'prepare'>): () => void {
  // O Safari ainda não tem requestIdleCallback.
  if (typeof window.requestIdleCallback === 'function') {
    let id = 0;
    const work = (deadline: IdleDeadline): void => {
      if (!scene.prepare(() => deadline.timeRemaining() > 4)) {
        id = window.requestIdleCallback(work);
      }
    };
    id = window.requestIdleCallback(work);
    return () => {
      window.cancelIdleCallback(id);
    };
  }
  let timer = 0;
  const work = (): void => {
    const end = performance.now() + SLICE;
    if (!scene.prepare(() => performance.now() < end)) {
      timer = window.setTimeout(work, PAUSE);
    }
  };
  timer = window.setTimeout(work, PAUSE);
  return () => {
    window.clearTimeout(timer);
  };
}
