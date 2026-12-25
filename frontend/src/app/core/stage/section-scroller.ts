import { DOCUMENT, isPlatformBrowser, type ViewportScroller } from '@angular/common';
import { inject, PLATFORM_ID, Service } from '@angular/core';
import { Router } from '@angular/router';

import { focusHeading } from '../platform/focus-heading';
import { isPlainClick } from '../platform/plain-click';
import { isSection, type Section, SECTIONS, Stage } from './stage';

type Position = [number, number];

/** Lugar em relação à seção: os pixels da página inteira mudam quando o mural carrega de novo. */
interface Spot {
  readonly section: Section;
  readonly offset: number;
}

/** Prateleiras da lojinha: só existem na página depois do catálogo. */
export const AISLE_PREFIX = 'secao-';

/** Gestos que dizem "agora quem manda na rolagem sou eu". `popstate` é o voltar do navegador. */
const TAKEOVER_EVENTS = ['wheel', 'touchmove', 'keydown', 'pointerdown', 'popstate'] as const;
/** Tempo para o mural e a lojinha chegarem do servidor e pararem de empurrar a página. */
const SETTLE_LIMIT_MS = 10_000;
/** Faixa de 1% da altura, pouco acima do meio da tela: domina a página a seção que passa por ela. */
const ACTIVE_BAND = '-40% 0px -59% 0px';

/**
 * Leva o convidado às seções da página inicial e anota em `Stage.section` a que domina a tela.
 * É também o `ViewportScroller` do roteador, para pílula, link de outra página e botão voltar
 * pararem no mesmo lugar. Só mede o layout ao partir, ao chegar e quando o conteúdo muda de
 * tamanho, nunca durante a rolagem.
 */
@Service()
export class SectionScroller implements ViewportScroller {
  private readonly stage = inject(Stage);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly spots = new WeakMap<Position, Spot>();
  /** Seção na faixa ativa, segundo o IntersectionObserver. */
  private seen: Section | null = null;
  /** Rolagem em curso: acaba quando o convidado assume, no prazo ou quando outra começa. */
  private trip: AbortController | null = null;
  private inGlide = false;

  /** Há um deslize em curso: o que passa na tela é só caminho. */
  get gliding(): boolean {
    return this.inGlide;
  }

  /** Acompanha as seções na tela. Devolve o fim do acompanhamento. */
  watch(): () => void {
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const { isIntersecting, target } of entries) {
                if (isIntersecting && isSection(target.id)) {
                  this.seen = target.id;
                }
              }
              this.report();
            },
            { rootMargin: ACTIVE_BAND },
          );
    for (const id of SECTIONS) {
      const section = this.document.getElementById(id);
      if (section) {
        observer?.observe(section);
      }
    }
    return () => {
      observer?.disconnect();
      this.trip?.abort();
      this.seen = null;
      this.stage.section.set(null);
    };
  }

  /** Clique em um link para uma seção ou prateleira da página inicial. */
  follow(event: MouseEvent, id: string, behavior: 'instant' | 'smooth'): void {
    if (!isPlainClick(event)) {
      return;
    }
    event.preventDefault();
    // Primeiro a rota: ela guarda onde o convidado está, para o botão voltar do navegador.
    void this.router.navigate(['/'], { fragment: id, scroll: 'manual' });
    this.glideTo(id, behavior);
  }

  /** O destino já vale como seção ativa, sem piscar as do caminho. */
  glideTo(id: string, behavior: 'instant' | 'smooth'): void {
    const target = this.document.getElementById(id);
    if (!target) {
      return;
    }
    const top = landingTop(target);
    if (behavior === 'instant' || Math.abs(top - window.scrollY) < 1) {
      this.landOn(id);
    } else {
      const signal = this.startTrip();
      const arrive = (): void => {
        this.landOn(id);
      };
      // Onde não há `scrollend`, a chegada é por tempo.
      const timer = setTimeout(arrive, 'onscrollend' in window ? 4000 : 1200);
      window.addEventListener('scrollend', arrive, { signal });
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        this.inGlide = false;
        this.report();
      });
      this.inGlide = true;
      this.stage.section.set(sectionOf(id));
      window.scrollTo({ top, behavior });
    }
    focusHeading(target);
  }

  /** Chegada por link: mostra o destino na hora e leva o foco ao título dele. */
  scrollToAnchor(id: string): void {
    this.landOn(id, focusHeading);
  }

  getScrollPosition(): Position {
    if (!this.isBrowser) {
      return [0, 0];
    }
    const position: Position = [window.scrollX, window.scrollY];
    const section = this.seen;
    const element = section === null ? null : this.document.getElementById(section);
    if (section !== null && element) {
      this.spots.set(position, { section, offset: -element.getBoundingClientRect().top });
    }
    return position;
  }

  scrollToPosition(position: Position): void {
    if (!this.isBrowser) {
      return;
    }
    const spot = this.spots.get(position);
    if (spot) {
      this.hold(() => {
        const section = this.document.getElementById(spot.section);
        return section ? pageTop(section) + spot.offset : null;
      });
    } else if (this.trip === null || this.trip.signal.aborted) {
      // Com uma chegada em curso, a página que abriu já escolheu onde parar.
      window.scrollTo({ left: position[0], top: position[1], behavior: 'instant' });
    }
  }

  setOffset(): void {
    // A folga das âncoras vem do CSS: `scroll-padding` e `scroll-margin`.
  }

  setHistoryScrollRestoration(restoration: ScrollRestoration): void {
    if (this.isBrowser) {
      window.history.scrollRestoration = restoration;
    }
  }

  /** `arrived` vem de novo quando a prateleira do link aparece no lugar da porta da lojinha. */
  private landOn(id: string, arrived?: (target: HTMLElement) => void): void {
    const section = sectionOf(id);
    const find = (): HTMLElement | null =>
      this.document.getElementById(id) ??
      (section === null ? null : this.document.getElementById(section));
    if (!find()) {
      return;
    }
    let current: HTMLElement | null = null;
    this.hold(() => {
      const target = find();
      if (target && target !== current) {
        current = target;
        arrived?.(target);
      }
      return target && landingTop(target);
    });
    if (section !== null) {
      this.seen = section;
      this.stage.section.set(section);
    }
  }

  /** Rola já e segura no lugar enquanto o que carrega empurra a página, até o convidado mexer. */
  private hold(destination: () => number | null): void {
    const signal = this.startTrip();
    const settle = (): void => {
      const top = destination();
      if (top !== null) {
        window.scrollTo({ top, behavior: 'instant' });
      }
    };
    settle();
    const resizing = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(settle);
    resizing?.observe(this.document.body);
    const timer = setTimeout(() => {
      this.trip?.abort();
    }, SETTLE_LIMIT_MS);
    signal.addEventListener('abort', () => {
      resizing?.disconnect();
      clearTimeout(timer);
    });
  }

  private startTrip(): AbortSignal {
    this.trip?.abort();
    const trip = new AbortController();
    this.trip = trip;
    for (const type of TAKEOVER_EVENTS) {
      window.addEventListener(
        type,
        () => {
          trip.abort();
        },
        { capture: true, passive: true, signal: trip.signal },
      );
    }
    return trip.signal;
  }

  private report(): void {
    if (!this.inGlide && this.seen !== null) {
      this.stage.section.set(this.seen);
    }
  }
}

/** Seção em que o destino fica: as prateleiras são da lojinha. */
function sectionOf(id: string): Section | null {
  if (isSection(id)) {
    return id;
  }
  return id.startsWith(AISLE_PREFIX) ? 'lojinha' : null;
}

function pageTop(target: HTMLElement): number {
  return target.getBoundingClientRect().top + window.scrollY;
}

/**
 * Rolagem que mostra o destino. Quem decide a folga é o CSS, como em um link sem JavaScript: o
 * `scroll-padding` da página desconta as pílulas e o `scroll-margin` negativo encosta a seção no
 * topo. Margem positiva não soma: descontaria as pílulas duas vezes.
 */
function landingTop(target: HTMLElement): number {
  const { scrollPaddingTop } = getComputedStyle(target.ownerDocument.documentElement);
  const { scrollMarginTop } = getComputedStyle(target);
  const padding = Number.parseFloat(scrollPaddingTop) || 0;
  const margin = Number.parseFloat(scrollMarginTop) || 0;
  return Math.max(0, pageTop(target) - padding - Math.min(margin, 0));
}
