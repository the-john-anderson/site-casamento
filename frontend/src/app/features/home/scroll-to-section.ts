import { type ViewportScroller } from '@angular/common';

const TAKEOVER_EVENTS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;

/**
 * Leva quem chegou por `/lojinha` ou `/mural` até a seção. Rola já e de novo quando a lojinha
 * carrega (ela empurra o mural para baixo), a não ser que o convidado tenha mexido na página.
 */
export async function scrollToSection(
  scroller: ViewportScroller,
  section: string,
  contentLoaded: Promise<void>,
): Promise<void> {
  const takeover = new AbortController();
  for (const type of TAKEOVER_EVENTS) {
    window.addEventListener(
      type,
      () => {
        takeover.abort();
      },
      { passive: true, signal: takeover.signal },
    );
  }

  await nextFrame();
  scroller.scrollToAnchor(section);
  await contentLoaded;
  await nextFrame();
  if (!takeover.signal.aborted) {
    scroller.scrollToAnchor(section);
    takeover.abort();
  }
}

/** Depois do render e do "rola para o topo" que o roteador faz na primeira navegação. */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      setTimeout(resolve);
    });
  });
}
