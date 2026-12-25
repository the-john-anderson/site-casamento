import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { type MockInstance } from 'vitest';

import { AudioService } from '../../core/audio/audio-service';
import { SilentAudio } from '../../core/audio/silent-audio';
import { SectionScroller } from '../../core/stage/section-scroller';
import { Stage } from '../../core/stage/stage';
import { Motion } from '../../shared';
import { type ScrollEngineOptions } from './scroll-engine';
import { ScrollWorld } from './scroll-world';
import { FakeObservers, stubCanvas } from './testing/fake-canvas';

describe('ScrollWorld', () => {
  let fixture: ComponentFixture<ScrollWorld>;
  let root: HTMLElement;
  let observers: FakeObservers;
  let play: MockInstance<AudioService['play']>;
  const reduced = signal(false);

  function create(): void {
    fixture = TestBed.createComponent(ScrollWorld);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    TestBed.tick();
  }

  function byTestId(testId: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    if (!found) {
      throw new Error(`Não achei ${testId}`);
    }
    return found;
  }

  interface EngineInside {
    options: ScrollEngineOptions;
    paused: boolean;
    scrollToProgress: (progress: number) => void;
    glideToProgress: (progress: number, onDone?: () => void) => void;
    cancelGlide: () => void;
    isStageInteractive: () => boolean;
  }

  function engine(): EngineInside | null {
    return (fixture.componentInstance as unknown as { engine: EngineInside | null }).engine;
  }

  function scrollStory(progress: number): void {
    engine()?.options.onProgress(progress);
    TestBed.tick();
  }

  function addMural(): HTMLElement {
    const mural = document.createElement('section');
    mural.id = 'mural';
    mural.append(document.createElement('h2'));
    document.body.append(mural);
    return mural;
  }

  beforeEach(() => {
    reduced.set(false);
    observers = new FakeObservers();
    observers.install();
    stubCanvas();
    vi.stubGlobal('scrollTo', vi.fn());
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AudioService, useExisting: SilentAudio }],
    });
    vi.spyOn(TestBed.inject(Motion), 'enabled').mockImplementation(() => !reduced());
    const audio: AudioService = TestBed.inject(AudioService);
    play = vi.spyOn(audio, 'play');
  });

  afterEach(() => {
    fixture.destroy();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('traz a história inteira como texto, com o título do casal no h1', () => {
    create();
    expect(root.querySelectorAll('h1')).toHaveLength(1);
    expect(root.querySelector('h1')?.textContent).toContain(
      'John & Laila • 29 de Maio de 2027 — STAGE CLEAR!',
    );
    expect([...root.querySelectorAll('h2')].map((title) => title.textContent.trim())).toEqual([
      'FASE 1-1: Praça da Vila do Sim',
      'FASE 1-2: Mirante do Pôr do Sol',
      'FASE 1-3: Altar das Estrelas',
    ]);
    expect(root.querySelectorAll('.speech')).toHaveLength(7);
    expect(byTestId('world-canvas').getAttribute('aria-hidden')).toBe('true');
    expect(byTestId('hud').getAttribute('aria-hidden')).toBe('true');
    expect(byTestId('world').getAttribute('data-phase')).toBe('1');
  });

  it('mostra uma fala por vez e enche a barra só com transform', () => {
    create();
    const stage = root.querySelector<HTMLElement>('.stage');
    scrollStory(0);
    expect(stage?.dataset['line']).toBe('0');
    scrollStory(0.5);
    expect(stage?.dataset['line']).toBe('4');
    expect(root.querySelector<HTMLElement>('.hud-fill')?.style.transform).toBe('scaleX(0.5)');
    scrollStory(1);
    expect(stage?.dataset['line']).toBe('7');
  });

  it('avisa a fase no quadro da página e toca só ao avançar', () => {
    create();
    const phase = TestBed.inject(Stage).phase;
    scrollStory(0);
    scrollStory(0.4);
    expect(phase()).toBe(2);
    expect(byTestId('world').getAttribute('data-phase')).toBe('2');
    expect(byTestId('hud').textContent).toContain('FASE 1-2');
    scrollStory(0.41);
    expect(play.mock.calls).toEqual([['phase']]);
    scrollStory(0.2);
    expect(phase()).toBe(1);
    expect(play).toHaveBeenCalledTimes(1);
    scrollStory(0.5);
    scrollStory(0.7);
    expect(phase()).toBe(3);
    expect(play).toHaveBeenCalledTimes(3);
  });

  it('não toca ao abrir no meio da história nem ao pular para o fim', () => {
    create();
    scrollStory(0.5);
    expect(TestBed.inject(Stage).phase()).toBe(2);
    scrollStory(1);
    expect(TestBed.inject(Stage).phase()).toBe(3);
    expect(play).not.toHaveBeenCalled();
  });

  it('não toca as fases que uma pílula atravessa no caminho', () => {
    create();
    const gliding = vi.spyOn(TestBed.inject(SectionScroller), 'gliding', 'get');
    gliding.mockReturnValue(true);
    scrollStory(0);
    scrollStory(0.4);
    scrollStory(0.7);
    expect(play).not.toHaveBeenCalled();
    gliding.mockReturnValue(false);
    scrollStory(0.5);
    scrollStory(0.72);
    expect(play.mock.calls).toEqual([['phase']]);
  });

  it('ao sair da página devolve a fase ao começo, para a trilha recomeçar da praça', () => {
    create();
    scrollStory(0.9);
    const { phase } = TestBed.inject(Stage);
    expect(phase()).toBe(3);
    fixture.destroy();
    expect(phase()).toBe(1);
    create();
    expect(byTestId('world').getAttribute('data-phase')).toBe('1');
  });

  it('pausar as animações vale para a cena em curso e para a próxima', () => {
    const motion = TestBed.inject(Motion);
    create();
    expect(engine()?.paused).toBe(false);
    motion.togglePaused();
    TestBed.tick();
    expect(engine()?.paused).toBe(true);
    reduced.set(true);
    TestBed.tick();
    reduced.set(false);
    TestBed.tick();
    expect(engine()?.paused).toBe(true);
    motion.togglePaused();
  });

  it('com 400% de zoom mostra as cenas paradas, com o texto todo à vista', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('height < 20rem'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    create();
    expect(engine()).toBeNull();
  });

  it('com movimento reduzido pinta três cenas paradas, e volta a andar se a preferência mudar', () => {
    reduced.set(true);
    create();
    expect(engine()).toBeNull();
    observers.resized();
    const stills = [...root.querySelectorAll<HTMLCanvasElement>('.still-canvas')];
    expect(stills).toHaveLength(3);
    const act = root.querySelector('[data-act-phase="2"]');
    if (act) {
      observers.intersect(act, true);
    }
    expect(TestBed.inject(Stage).phase()).toBe(2);

    reduced.set(false);
    TestBed.tick();
    expect(engine()).not.toBeNull();
    expect(stills.map(({ width }) => width)).toEqual([0, 0, 0]);
  });

  it('com JavaScript os noivos em SVG dão lugar ao canvas', () => {
    create();
    expect(root.querySelector('pm-couple')).toBeNull();
  });

  it('pula para o mural levando a rolagem, o foco e o endereço', async () => {
    create();
    const mural = addMural();
    for (const testId of ['skip-story', 'enter-mural']) {
      const link = byTestId(testId);
      expect(link.getAttribute('href')).toBe('/#mural');
      link.click();
      expect(document.activeElement).toBe(mural.querySelector('h2'));
    }
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/#mural');
  });

  it('chegar pelo teclado ao botão do altar leva a história até ele', () => {
    create();
    scrollStory(0.1);
    const running = engine();
    const jump = vi.fn();
    if (running) {
      running.scrollToProgress = jump;
    }
    const enter = byTestId('enter-mural');
    enter.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(jump).toHaveBeenCalledExactlyOnceWith(1);
    scrollStory(1);
    enter.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(jump).toHaveBeenCalledTimes(1);
  });

  it('botões Voltar e Avançar encenam balão por balão e ocultam os controles no STAGE CLEAR!', () => {
    create();
    const running = engine();
    const glide = vi.fn<(progress: number, onDone?: () => void) => void>();
    if (running) {
      running.glideToProgress = glide;
    }
    const prev = byTestId('story-prev') as HTMLButtonElement;
    const next = byTestId('story-next') as HTMLButtonElement;
    const nav = byTestId('story-nav');
    expect(prev.disabled).toBe(true);
    expect(next.textContent).toContain('Avançar');
    expect(nav.hidden).toBe(false);

    next.click();
    expect(glide).toHaveBeenLastCalledWith(0.18, expect.any(Function));
    expect(play).toHaveBeenLastCalledWith('click');

    // Segundo clique rápido encadeia para o próximo marco sem perder o passo.
    next.click();
    expect(glide).toHaveBeenLastCalledWith(0.29, expect.any(Function));
    glide.mock.calls.at(-1)?.[1]?.();

    scrollStory(0.29);
    expect(prev.disabled).toBe(false);
    expect(root.querySelector<HTMLElement>('.stage')?.dataset['dir']).toBe('forward');

    prev.click();
    expect(glide).toHaveBeenLastCalledWith(0.18, expect.any(Function));
    expect(play).toHaveBeenLastCalledWith('back');
    glide.mock.calls.at(-1)?.[1]?.();

    scrollStory(0.18);
    expect(root.querySelector<HTMLElement>('.stage')?.dataset['dir']).toBe('back');

    scrollStory(0.76);
    expect(next.textContent).toContain('Ver final');

    scrollStory(1);
    expect(nav.hidden).toBe(true);
  });

  it('setas do teclado avançam e voltam uma cena por vez e respeitam limites e campos', () => {
    create();
    const running = engine();
    const glide = vi.fn<(progress: number, onDone?: () => void) => void>((_p, onDone) => {
      onDone?.();
    });
    if (running) {
      running.glideToProgress = glide;
      running.isStageInteractive = () => true;
    }
    const stage = TestBed.inject(Stage);
    stage.gateOpen.set(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    expect(glide).not.toHaveBeenCalled();

    stage.gateOpen.set(false);
    TestBed.tick();

    const press = (
      key: string,
      init: KeyboardEventInit = {},
      target: EventTarget = window,
    ): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      return event;
    };

    expect(press('ArrowRight').defaultPrevented).toBe(true);
    expect(glide).toHaveBeenLastCalledWith(0.18, expect.any(Function));
    // Segurar a tecla não dispara uma rajada de cenas.
    expect(press('ArrowRight', { repeat: true }).defaultPrevented).toBe(true);
    expect(glide).toHaveBeenCalledTimes(1);

    scrollStory(0.18);
    expect(press('ArrowLeft').defaultPrevented).toBe(true);
    expect(glide).toHaveBeenLastCalledWith(0, expect.any(Function));

    expect(press('ArrowDown').defaultPrevented).toBe(true);
    expect(glide).toHaveBeenLastCalledWith(0.29, expect.any(Function));
    expect(press('ArrowUp').defaultPrevented).toBe(true);
    expect(glide).toHaveBeenLastCalledWith(0, expect.any(Function));
    expect(press(' ').defaultPrevented).toBe(true);

    // Evento já tratado por outro controle (ex.: Space fechando a tela inicial) é ignorado.
    const handled = new KeyboardEvent('keydown', { key: ' ', cancelable: true });
    handled.preventDefault();
    const beforeHandled = glide.mock.calls.length;
    window.dispatchEvent(handled);
    expect(glide).toHaveBeenCalledTimes(beforeHandled);

    // Dentro de um campo de texto, as setas não interferem.
    const input = document.createElement('input');
    document.body.append(input);
    const beforeInput = glide.mock.calls.length;
    expect(press('ArrowRight', {}, input).defaultPrevented).toBe(false);
    expect(glide).toHaveBeenCalledTimes(beforeInput);

    // No STAGE CLEAR!, seta para baixo devolve a rolagem natural rumo ao Mural.
    scrollStory(1);
    expect(press('ArrowDown').defaultPrevented).toBe(false);
    expect(press('ArrowLeft').defaultPrevented).toBe(true);
    expect(glide).toHaveBeenLastCalledWith(0.76, expect.any(Function));
  });

  it('digita a fala em modo RPG ao trocar de balão e completa no clique', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    create();
    TestBed.inject(Stage).gateOpen.set(false);
    TestBed.tick();

    scrollStory(0.18);
    const speech = root.querySelector<HTMLElement>('.speech[data-beat="1"]');
    const typed = speech?.querySelector<HTMLElement>('.speech-typed');
    expect(speech?.hasAttribute('data-typing')).toBe(true);

    frames.splice(0).forEach((cb) => {
      cb(100);
    });
    frames.splice(0).forEach((cb) => {
      cb(180);
    });
    expect((typed?.textContent.length ?? 0) > 1).toBe(true);

    speech?.closest('.dialogue')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(speech?.hasAttribute('data-typing')).toBe(false);
    expect(typed?.textContent).toBe('');
  });
});
