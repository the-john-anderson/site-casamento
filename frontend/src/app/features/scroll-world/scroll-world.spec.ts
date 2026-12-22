import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';

import { AudioService } from '../../core/audio/audio-service';
import { SilentAudio } from '../../core/audio/silent-audio';
import { Motion } from '../../shared';
import { type ScrollEngineOptions } from './scroll-engine';
import { ScrollWorld } from './scroll-world';

const observers: { notify: IntersectionObserverCallback; target: Element | null }[] = [];

class FakeIntersectionObserver {
  private readonly entry;

  constructor(notify: IntersectionObserverCallback) {
    this.entry = { notify, target: null as Element | null };
    observers.push(this.entry);
  }

  observe(target: Element): void {
    this.entry.target = target;
  }

  disconnect(): void {
    this.entry.target = null;
  }
}

class FakeResizeObserver {
  observe = vi.fn();
  disconnect = vi.fn();
}

describe('ScrollWorld', () => {
  let fixture: ComponentFixture<ScrollWorld>;
  let root: HTMLElement;

  function create(): void {
    TestBed.configureTestingModule({
      providers: [{ provide: AudioService, useExisting: SilentAudio }],
    });
    fixture = TestBed.createComponent(ScrollWorld);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    TestBed.tick();
  }

  function link(testId: string): HTMLAnchorElement {
    const found = root.querySelector<HTMLAnchorElement>(`[data-testid="${testId}"]`);
    if (!found) {
      throw new Error(`Não achei ${testId}`);
    }
    return found;
  }

  function options(): ScrollEngineOptions {
    const { engine } = fixture.componentInstance as unknown as {
      engine: { options: ScrollEngineOptions } | null;
    };
    if (!engine) {
      throw new Error('Motor não iniciado');
    }
    return engine.options;
  }

  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('sem rede'))),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('já traz o frame 0 e a história inteira como texto', () => {
    create();
    const cover = root.querySelector('img');
    expect(cover?.getAttribute('src')).toBe('/assets/scroll-world/frame_000.webp');
    expect(cover?.getAttribute('fetchpriority')).toBe('high');
    expect(root.querySelector('h1')?.textContent).toContain('John & Laila • 29 de Maio de 2027');
    expect(root.querySelectorAll('h2')).toHaveLength(2);
  });

  it('acompanha o frame sem passar pelo Angular', () => {
    create();
    const { onFrame, stage } = options();
    const hearts = root.querySelectorAll<HTMLElement>('.heart');
    onFrame(35.5);
    expect(stage.dataset['act']).toBe('1');
    expect([...hearts].map((heart) => heart.style.getPropertyValue('--fill'))).toEqual([
      '1',
      '0.5',
      '',
    ]);
    onFrame(71);
    expect(stage.dataset['act']).toBe('2');
  });

  it('com movimento reduzido não liga o motor, e liga se a preferência mudar', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: AudioService, useExisting: SilentAudio }],
    });
    const motion = TestBed.inject(Motion);
    const reduced = signal(true);
    vi.spyOn(motion, 'enabled').mockImplementation(() => !reduced());
    fixture = TestBed.createComponent(ScrollWorld);
    TestBed.tick();
    expect(options).toThrow('Motor não iniciado');
    expect(fetch).not.toHaveBeenCalled();

    reduced.set(false);
    TestBed.tick();
    const { canvas } = options();
    canvas.width = 300;

    reduced.set(true);
    TestBed.tick();
    expect(options).toThrow('Motor não iniciado');
    expect(canvas.width).toBe(0);
  });

  it('pula para a lojinha levando a rolagem e o foco', () => {
    create();
    const shop = document.createElement('section');
    shop.id = 'lojinha';
    shop.append(document.createElement('h2'));
    document.body.append(shop);
    for (const testId of ['skip-to-shop', 'enter-shop']) {
      link(testId).click();
      expect(document.activeElement).toBe(shop.querySelector('h2'));
    }
    expect(shop.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('com Ctrl segue como link comum', () => {
    create();
    const shop = document.createElement('section');
    shop.id = 'lojinha';
    document.body.append(shop);
    const click = new MouseEvent('click', { ctrlKey: true, bubbles: true, cancelable: true });
    link('skip-to-shop').addEventListener('click', (event) => {
      expect(event.defaultPrevented).toBe(false);
      event.preventDefault();
    });
    link('skip-to-shop').dispatchEvent(click);
    expect(shop.scrollIntoView).not.toHaveBeenCalled();
  });

  it('some com o botão de pular depois do herói', () => {
    create();
    const skip = link('skip-to-shop');
    const watcher = observers.find((observer) => observer.target === skip.parentElement);
    const notify = (isIntersecting: boolean): void => {
      watcher?.notify(
        [{ isIntersecting } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    };
    notify(false);
    expect(skip.classList.contains('is-away')).toBe(true);
    notify(true);
    expect(skip.classList.contains('is-away')).toBe(false);
  });

  it('focar o link do altar pelo teclado leva a história até ele', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    create();
    link('enter-shop').focus();
    expect(scrollBy).toHaveBeenCalledTimes(1);
    options().onFrame(71);
    link('skip-to-shop').focus();
    link('enter-shop').focus();
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it('sem as APIs de observação fica na imagem parada', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    create();
    expect(options).toThrow('Motor não iniciado');
  });

  it('desliga o motor ao sair da página', () => {
    create();
    const { canvas } = options();
    canvas.width = 300;
    fixture.destroy();
    expect(canvas.width).toBe(0);
  });
});
