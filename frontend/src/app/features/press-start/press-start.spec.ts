import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { AudioService } from '../../core/audio/audio-service';
import { SilentAudio } from '../../core/audio/silent-audio';
import { PressStart } from './press-start';
import { PressStartState } from './press-start-state';

describe('PressStart', () => {
  let root: HTMLElement;
  let audio: SilentAudio;
  let state: PressStartState;

  function open(): void {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AudioService, useExisting: SilentAudio }],
    });
    audio = TestBed.inject(SilentAudio);
    state = TestBed.inject(PressStartState);
    vi.spyOn(audio, 'unlock');
    vi.spyOn(audio, 'startBgm');
    const fixture = TestBed.createComponent(PressStart);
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

  function button(text: string): HTMLButtonElement {
    const found = [...root.querySelectorAll('button')].find((item) =>
      item.textContent.includes(text),
    );
    if (!found) {
      throw new Error(`Não achei "${text}"`);
    }
    return found;
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    const main = document.createElement('main');
    main.id = 'conteudo';
    main.tabIndex = -1;
    document.body.append(main);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('é um diálogo com nome, recebe o foco e trava a página', () => {
    open();
    const dialog = root.querySelector('[role="dialog"]');
    expect(document.activeElement).toBe(dialog);
    expect(dialog?.hasAttribute('data-scroll-lock')).toBe(true);
    expect(state.blocking()).toBe(true);
    expect(root.querySelector('#press-start-title')?.textContent).toContain('John & Laila');
  });

  it('no Start libera o áudio uma vez, pede a trilha, fecha e passa o foco', () => {
    open();
    button('PRESS START').click();
    TestBed.tick();
    expect(audio.unlock).toHaveBeenCalledTimes(1);
    expect(audio.startBgm).toHaveBeenCalledTimes(1);
    expect(audio.muted()).toBe(false);
    expect(state.open()).toBe(false);
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement?.id).toBe('conteudo');
  });

  it('aceita toque em qualquer ponto', () => {
    open();
    root.querySelector<HTMLElement>('.overlay')?.click();
    expect(state.open()).toBe(false);
  });

  it('começa sem som quando pedido', () => {
    open();
    button('sem som').click();
    expect(audio.muted()).toBe(true);
    expect(state.open()).toBe(false);
  });

  it.each(['a', ' ', 'Enter', 'ArrowDown'])('aceita a tecla "%s"', (key) => {
    open();
    expect(press(key).defaultPrevented).toBe(true);
    expect(state.open()).toBe(false);
    expect(audio.unlock).toHaveBeenCalled();
  });

  it('ignora atalhos, teclas de função e modificadoras', () => {
    open();
    press('r', { ctrlKey: true });
    press('F5');
    press('Shift');
    press('x', { repeat: true });
    expect(state.open()).toBe(true);
  });

  it('deixa Enter e espaço com o botão focado', () => {
    open();
    button('sem som').focus();
    expect(press('Enter').defaultPrevented).toBe(false);
    expect(state.open()).toBe(true);
  });

  it('Esc fecha sem pedir a trilha', () => {
    open();
    press('Escape');
    expect(state.open()).toBe(false);
    expect(audio.startBgm).not.toHaveBeenCalled();
  });

  it('prende o Tab entre os botões, nos dois sentidos', () => {
    open();
    const start = button('PRESS START');
    const quiet = button('sem som');
    for (const expected of [start, quiet, start]) {
      press('Tab');
      expect(document.activeElement).toBe(expected);
    }
    for (const expected of [quiet, start]) {
      press('Tab', { shiftKey: true });
      expect(document.activeElement).toBe(expected);
    }
    state.dismiss();
    expect(press('Tab').defaultPrevented).toBe(false);
  });

  it('lembra na sessão: ao recarregar não aparece e deixa a trilha pedida', () => {
    open();
    button('PRESS START').click();
    root.remove();
    TestBed.resetTestingModule();
    open();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(state.blocking()).toBe(false);
    expect(audio.startBgm).toHaveBeenCalledTimes(1);
  });

  it('funciona com o armazenamento bloqueado', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('bloqueado');
    });
    open();
    expect(state.open()).toBe(true);
    button('PRESS START').click();
    expect(state.open()).toBe(false);
  });

  it('fecha se o convidado navegar pela barra superior', async () => {
    open();
    await TestBed.inject(Router).navigate([], {
      fragment: 'lojinha',
      onSameUrlNavigation: 'reload',
    });
    expect(state.open()).toBe(false);
  });
});
