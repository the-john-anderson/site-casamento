import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { SectionScroller } from './section-scroller';
import { type Section, SECTIONS, Stage } from './stage';

/** Página de mentira: cada seção tem um topo, e rolar muda o que `getBoundingClientRect` devolve. */
describe('SectionScroller', () => {
  let scroller: SectionScroller;
  let stage: Stage;
  let stop: () => void;
  let scrollTo: ReturnType<typeof vi.fn<(options: ScrollToOptions) => void>>;
  let see: (section: Section) => void;
  let resize: () => void;
  const tops = new Map<string, number>();

  function mount(id: string, top: number): HTMLElement {
    const element = document.createElement('section');
    element.id = id;
    element.append(document.createElement('h2'));
    tops.set(id, top);
    element.getBoundingClientRect = () => new DOMRect(0, (tops.get(id) ?? 0) - window.scrollY);
    document.body.append(element);
    return element;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'DOMRect',
      class {
        constructor(
          readonly left: number,
          readonly top: number,
        ) {}
      },
    );
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(notify: (entries: Partial<IntersectionObserverEntry>[]) => void) {
          see = (section) => {
            const target = document.getElementById(section);
            notify(target ? [{ isIntersecting: true, target }] : []);
          };
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private live = true;
        constructor(notify: () => void) {
          resize = () => {
            if (this.live) {
              notify();
            }
          };
        }
        observe = vi.fn();
        disconnect = (): void => {
          this.live = false;
        };
      },
    );
    vi.stubGlobal('scrollY', 0);
    scrollTo = vi.fn<(options: ScrollToOptions) => void>(({ top, behavior }) => {
      if (behavior !== 'smooth') {
        vi.stubGlobal('scrollY', top);
      }
    });
    vi.stubGlobal('scrollTo', scrollTo);
    document.documentElement.style.scrollPaddingTop = '84px';
    SECTIONS.forEach((section, index) => mount(section, index * 1000));
    scroller = TestBed.inject(SectionScroller);
    stage = TestBed.inject(Stage);
    stop = scroller.watch();
    see('historia');
  });

  afterEach(() => {
    stop();
    document.body.replaceChildren();
    document.documentElement.removeAttribute('style');
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('anota a seção que domina a tela e esquece ao sair da página', () => {
    expect(stage.section()).toBe('historia');
    see('mural');
    expect(stage.section()).toBe('mural');
    stop();
    expect(stage.section()).toBeNull();
  });

  it('desliza até a seção sem piscar as do caminho e leva o foco ao título', () => {
    scroller.glideTo('lojinha', 'smooth');
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1916, behavior: 'smooth' });
    expect(document.activeElement).toBe(document.querySelector('#lojinha h2'));
    see('mural');
    expect(stage.section()).toBe('lojinha');
    window.dispatchEvent(new Event('scrollend'));
    expect(stage.section()).toBe('lojinha');
    see('mural');
    expect(stage.section()).toBe('mural');
  });

  it('chega por tempo onde não existe scrollend, e mais tarde se ele existe mas não vem', () => {
    const arrival = { top: 916, behavior: 'instant' };
    scroller.glideTo('mural', 'smooth');
    vi.advanceTimersByTime(3999);
    expect(scrollTo).not.toHaveBeenCalledWith(arrival);
    vi.advanceTimersByTime(1);
    expect(scrollTo).toHaveBeenLastCalledWith(arrival);

    vi.stubGlobal('scrollY', 0);
    scrollTo.mockClear();
    const scrollend = Object.getOwnPropertyDescriptor(window, 'onscrollend') ?? {};
    Reflect.deleteProperty(window, 'onscrollend');
    scroller.glideTo('mural', 'smooth');
    Object.defineProperty(window, 'onscrollend', scrollend);
    vi.advanceTimersByTime(1200);
    expect(scrollTo).toHaveBeenLastCalledWith(arrival);
  });

  it('solta a rolagem se o convidado assumir no meio do caminho', () => {
    scroller.glideTo('lojinha', 'smooth');
    window.dispatchEvent(new Event('wheel'));
    expect(stage.section()).toBe('historia');
    window.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(5000);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('clique em link de seção põe o fragmento na URL e vai; com Ctrl segue como link comum', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const plain = new MouseEvent('click', { cancelable: true });
    scroller.follow(plain, 'mural', 'instant');
    expect(plain.defaultPrevented).toBe(true);
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/'], {
      fragment: 'mural',
      scroll: 'manual',
    });
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 916, behavior: 'instant' });

    for (const keys of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      const click = new MouseEvent('click', { cancelable: true, ...keys });
      scroller.follow(click, 'lojinha', 'instant');
      expect(click.defaultPrevented).toBe(false);
    }
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('desliza até uma prateleira: a seção da vez é a lojinha e o foco vai para o título dela', () => {
    const aisle = mount('secao-cozinha', 2400);
    aisle.replaceChildren(document.createElement('h3'));
    scroller.glideTo('secao-cozinha', 'smooth');
    expect(scroller.gliding).toBe(true);
    expect(stage.section()).toBe('lojinha');
    expect(document.activeElement).toBe(aisle.querySelector('h3'));
    window.dispatchEvent(new Event('scrollend'));
    expect(scroller.gliding).toBe(false);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 2316, behavior: 'instant' });
  });

  it('com movimento reduzido vai direto', () => {
    scroller.glideTo('mural', 'instant');
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 916, behavior: 'instant' });
    expect(stage.section()).toBe('mural');
  });

  it('segura o destino enquanto o mural carrega, até o convidado mexer', () => {
    scroller.scrollToAnchor('lojinha');
    tops.set('lojinha', 2600);
    resize();
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 2516, behavior: 'instant' });
    window.dispatchEvent(new Event('touchmove'));
    tops.set('lojinha', 3000);
    resize();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('desiste de segurar depois de um tempo', () => {
    scroller.scrollToAnchor('mural');
    vi.advanceTimersByTime(10_000);
    resize();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('mostra a porta da lojinha enquanto a prateleira do link não existe', () => {
    scroller.scrollToAnchor('secao-cozinha');
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1916, behavior: 'instant' });
    expect(document.activeElement).toBe(document.querySelector('#lojinha h2'));
    mount('secao-cozinha', 2400);
    resize();
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 2316, behavior: 'instant' });
    expect(document.activeElement).toBe(document.querySelector('#secao-cozinha h2'));
  });

  it('ignora âncora que não existe', () => {
    scroller.scrollToAnchor('nada');
    expect(scrollTo).not.toHaveBeenCalled();
    expect(stage.section()).toBe('historia');
  });

  it('encosta no topo a seção com scroll-margin negativo e não desconta as pílulas duas vezes', () => {
    const mural = document.getElementById('mural');
    mural?.style.setProperty('scroll-margin-top', '-84px');
    scroller.scrollToAnchor('mural');
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'instant' });
    mural?.style.setProperty('scroll-margin-top', '84px');
    scroller.scrollToAnchor('mural');
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 916, behavior: 'instant' });
  });

  it('no voltar do navegador devolve o lugar dentro da seção, mesmo com o mural de outro tamanho', () => {
    vi.stubGlobal('scrollY', 2300);
    see('lojinha');
    const place = scroller.getScrollPosition();
    tops.set('lojinha', 1400);
    scroller.scrollToPosition(place);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1700, behavior: 'instant' });
    tops.set('lojinha', 2000);
    resize();
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 2300, behavior: 'instant' });
  });

  it('em outra página começa do topo, menos quando ela já escolheu onde parar', () => {
    scroller.scrollToPosition([0, 0]);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, top: 0, behavior: 'instant' });
    scroller.scrollToAnchor('mural');
    scroller.scrollToPosition([0, 0]);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 916, behavior: 'instant' });
  });

  it('o voltar do navegador vale mais do que a chegada por link em curso', () => {
    scroller.scrollToAnchor('mural');
    window.dispatchEvent(new PopStateEvent('popstate'));
    scroller.scrollToPosition([0, 4200]);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, top: 4200, behavior: 'instant' });
    scrollTo.mockClear();
    resize();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('entrega a restauração da rolagem ao roteador', () => {
    scroller.setHistoryScrollRestoration('manual');
    expect(window.history.scrollRestoration).toBe('manual');
  });
});
