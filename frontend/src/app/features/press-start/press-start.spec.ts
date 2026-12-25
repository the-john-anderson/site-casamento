import { TestBed } from '@angular/core/testing';

import { AudioService } from '../../core/audio/audio-service';
import { SilentAudio } from '../../core/audio/silent-audio';
import { Stage } from '../../core/stage/stage';
import { PressStart } from './press-start';

describe('PressStart', () => {
  let root: HTMLElement;
  let audio: SilentAudio;
  let stage: Stage;
  let passed: ReturnType<typeof vi.fn<() => void>>;

  /** Abre a página como o navegador faria: digitada, recarregada ou pelo histórico. */
  function enter(type: 'navigate' | 'reload' | 'back_forward' = 'navigate'): void {
    const entry = { type, name: '', entryType: 'navigation', startTime: 0, duration: 0 };
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ ...entry, toJSON: () => entry }]);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: AudioService, useExisting: SilentAudio }],
    });
    audio = TestBed.inject(SilentAudio);
    stage = TestBed.inject(Stage);
    vi.spyOn(audio, 'preload');
    vi.spyOn(audio, 'powerOn');
    show();
  }

  function show(): void {
    const fixture = TestBed.createComponent(PressStart);
    passed = vi.fn<() => void>();
    fixture.componentInstance.passed.subscribe(passed);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    TestBed.tick();
  }

  function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    (document.activeElement ?? document.body).dispatchEvent(event);
    TestBed.tick();
    return event;
  }

  const gate = (): HTMLElement | null => root.querySelector('[data-testid="press-start"]');
  const button = (): HTMLButtonElement | null => root.querySelector('button');

  function start(): void {
    button()?.click();
    TestBed.tick();
  }

  beforeEach(() => {
    sessionStorage.clear();
    const main = document.createElement('main');
    main.id = 'conteudo';
    main.tabIndex = -1;
    document.body.append(main);
  });

  afterEach(() => {
    document.body.replaceChildren();
    document.documentElement.removeAttribute('data-started');
    vi.restoreAllMocks();
  });

  it('cobre a página, trava a rolagem, foca o botão e já baixa a trilha', () => {
    enter();
    expect(gate()?.getAttribute('aria-modal')).toBe('true');
    expect(gate()?.textContent).toContain('JOHN & LAILA • 29/05/2027');
    expect(gate()?.textContent).toContain('Ligue o som para a experiência completa');
    expect(button()?.textContent).toContain('Clique aqui para começar');
    expect(root.hasAttribute('data-scroll-lock')).toBe(true);
    expect(stage.gateOpen()).toBe(true);
    expect(root.querySelectorAll('button, a')).toHaveLength(1);
    expect(document.activeElement).toBe(button());
    expect(button()?.hasAttribute('aria-disabled')).toBe(false);
    expect(audio.preload).toHaveBeenCalledTimes(1);
    expect(passed).not.toHaveBeenCalled();
  });

  it('no clique liga o som dentro do gesto, solta a página e passa o foco', () => {
    enter();
    button()?.click();
    expect(audio.powerOn).toHaveBeenCalledTimes(1);
    expect(stage.gateOpen()).toBe(false);
    TestBed.tick();
    expect(gate()).toBeNull();
    expect(root.hasAttribute('data-scroll-lock')).toBe(false);
    expect(document.activeElement?.id).toBe('conteudo');
    expect(passed).toHaveBeenCalledTimes(1);
  });

  it.each(['Enter', ' '])('abre com a tecla "%s", mesmo com o foco fora do botão', (key) => {
    enter();
    button()?.blur();
    expect(press(key).defaultPrevented).toBe(true);
    expect(audio.powerOn).toHaveBeenCalledTimes(1);
    expect(stage.gateOpen()).toBe(false);
  });

  it('nada mais abre: Esc, outras teclas, atalhos, tecla ainda apertada e clique no fundo', () => {
    enter();
    for (const key of ['Escape', 'a', 'ArrowDown', 'F5']) {
      expect(press(key).defaultPrevented).toBe(false);
    }
    press('Enter', { ctrlKey: true });
    expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
    gate()?.click();
    expect(stage.gateOpen()).toBe(true);
    expect(audio.powerOn).not.toHaveBeenCalled();
  });

  it('o Tab não escapa, nos dois sentidos', () => {
    enter();
    for (const shiftKey of [false, true]) {
      button()?.blur();
      expect(press('Tab', { shiftKey }).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(button());
    }
    start();
    expect(press('Tab').defaultPrevented).toBe(false);
  });

  it.each(['reload', 'back_forward'] as const)('depois do Start, %s não mostra de novo', (type) => {
    enter();
    start();
    enter(type);
    expect(gate()).toBeNull();
    expect(stage.gateOpen()).toBe(false);
    expect(document.documentElement.hasAttribute('data-started')).toBe(true);
    expect(audio.preload).not.toHaveBeenCalled();
    expect(passed).toHaveBeenCalledTimes(1);
  });

  it('digitar o endereço de novo mostra, mesmo em uma aba que já passou pelo Start', () => {
    enter();
    start();
    document.documentElement.setAttribute('data-started', '');
    enter('navigate');
    expect(gate()).not.toBeNull();
    expect(document.documentElement.hasAttribute('data-started')).toBe(false);
  });

  it('recarregar sem ter apertado Start mostra', () => {
    enter();
    enter('reload');
    expect(stage.gateOpen()).toBe(true);
  });

  it('navegando dentro do app não volta depois do Start', () => {
    enter();
    start();
    show();
    expect(gate()).toBeNull();
    expect(passed).not.toHaveBeenCalled();
  });

  it('solta o resto do site se a página sair com a tela aberta', () => {
    enter();
    TestBed.resetTestingModule();
    expect(stage.gateOpen()).toBe(false);
  });

  it('funciona com o armazenamento bloqueado', () => {
    for (const method of ['getItem', 'setItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('bloqueado');
      });
    }
    enter('reload');
    expect(stage.gateOpen()).toBe(true);
    start();
    expect(stage.gateOpen()).toBe(false);
  });
});
