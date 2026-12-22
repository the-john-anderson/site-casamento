import { type ViewportScroller } from '@angular/common';
import { type ActivatedRouteSnapshot } from '@angular/router';

const TAKEOVER_EVENTS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
/** Seções da lojinha: só existem na página depois que o catálogo carrega. */
const AISLE_PREFIX = 'secao-';

/** Para onde o link leva: `#secao-faxina` ganha de `/lojinha`. `null` é a página do começo. */
export function linkedSection({ data, fragment }: ActivatedRouteSnapshot): string | null {
  if (fragment === 'lojinha' || fragment === 'mural' || fragment?.startsWith(AISLE_PREFIX)) {
    return fragment;
  }
  const section: unknown = data['section'];
  return typeof section === 'string' ? section : null;
}

/**
 * Leva quem chegou por um link direto até a seção. Rola já e de novo quando a lojinha carrega (ela
 * cria as próprias seções e empurra o mural para baixo), a não ser que o convidado tenha mexido na
 * página.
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
  scroller.scrollToAnchor(section.startsWith(AISLE_PREFIX) ? 'lojinha' : section);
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
