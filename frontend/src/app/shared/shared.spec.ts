import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form, FormField, maxLength, required } from '@angular/forms/signals';

import { AudioService } from '../core/audio/audio-service';
import { SilentAudio } from '../core/audio/silent-audio';
import {
  Button,
  Chip,
  Dialog,
  Motion,
  Snackbar,
  SnackbarRegion,
  SpringIn,
  Sprite,
  TextField,
} from '.';

@Component({
  imports: [Button, Chip, Dialog, FormField, SnackbarRegion, SpringIn, Sprite, TextField],
  template: `
    <button
      pmButton
      type="button"
      id="save"
      [loading]="loading()"
      (click)="clicks.set(clicks() + 1)"
    >
      Salvar
    </button>
    <button pmChip type="button" id="chip" [selected]="loading()">Cota</button>
    <pm-text-field label="Recado" hint="Vale zoeira" multiline [formField]="form.message" />
    <pm-text-field label="Valor" prefix="R$" [(value)]="amount" [error]="serverError()" />
    <pm-dialog
      heading="Sofá"
      describedBy="fala"
      [(open)]="open"
      (closed)="closes.set(closes() + 1)"
    >
      <p id="fala">Conteúdo</p>
    </pm-dialog>
    <pm-sprite name="sem-desenho" alt="Sofá" [size]="64" />
    <ul>
      <li pmSpringIn="pop">a</li>
      <li pmSpringIn>b</li>
    </ul>
    <pm-snackbar-region />
  `,
})
class Host {
  readonly loading = signal(false);
  readonly clicks = signal(0);
  readonly closes = signal(0);
  readonly open = signal(false);
  readonly amount = signal('10');
  readonly serverError = signal<string | null>(null);
  readonly model = signal({ message: '' });
  readonly form = form(this.model, (path) => {
    required(path.message, { message: 'Escreva algo.' });
    maxLength(path.message, 10, { message: 'Recado longo demais.' });
  });
}

describe('componentes compartilhados', () => {
  let fixture: ComponentFixture<Host>;
  let root: HTMLElement;

  function findAs<T extends HTMLElement>(selector: string, type: new () => T): T {
    const element = root.querySelector(selector);
    if (!(element instanceof type)) {
      throw new Error(`Não achei ${selector}`);
    }
    return element;
  }

  function find(selector: string): HTMLElement {
    return findAs(selector, HTMLElement);
  }

  beforeEach(async () => {
    // O jsdom não implementa <dialog> modal.
    HTMLDialogElement.prototype.showModal = function (): void {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (): void {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({
      providers: [{ provide: AudioService, useExisting: SilentAudio }],
    });
    fixture = TestBed.createComponent(Host);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  it('botão: ignora cliques em loading sem perder o foco nem o nome', async () => {
    const click = vi.spyOn(TestBed.inject(SilentAudio), 'play');
    const button = findAs('#save', HTMLButtonElement);
    button.click();
    expect(fixture.componentInstance.clicks()).toBe(1);
    expect(click).toHaveBeenCalledTimes(1);

    fixture.componentInstance.loading.set(true);
    await fixture.whenStable();
    button.click();
    expect(fixture.componentInstance.clicks()).toBe(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toContain('Salvar');
    expect(find('#chip').getAttribute('aria-pressed')).toBe('true');
  });

  it('campo: liga label, dica, erro e contador, e mostra o erro só depois do toque', async () => {
    const area = findAs('textarea', HTMLTextAreaElement);
    expect(find(`label[for="${area.id}"]`).textContent).toContain('Recado');
    expect(area.getAttribute('aria-invalid')).toBeNull();
    expect(find('.counter').textContent.trim()).toBe('0/10');

    area.value = 'recado enorme 💍';
    area.dispatchEvent(new Event('input'));
    area.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(fixture.componentInstance.model().message).toBe('recado enorme 💍');
    expect(find('.counter').textContent.trim()).toBe('15/10');
    expect(area.getAttribute('aria-invalid')).toBe('true');
    const described = (area.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => find(`#${id}`).textContent);
    expect(described).toEqual(['Recado longo demais.', 'Vale zoeira']);
  });

  it('campo solto: two-way binding e erro do servidor', async () => {
    const input = findAs('input', HTMLInputElement);
    expect(input.value).toBe('10');
    input.value = '25,00';
    input.dispatchEvent(new Event('input'));
    fixture.componentInstance.serverError.set('Valor abaixo do mínimo.');
    await fixture.whenStable();
    expect(fixture.componentInstance.amount()).toBe('25,00');
    expect(root.textContent).toContain('Valor abaixo do mínimo.');
  });

  it('diálogo: abre, fecha pelo X e pelo backdrop, e avisa uma vez', async () => {
    const dialog = findAs('dialog', HTMLDialogElement);
    const { open, closes } = fixture.componentInstance;
    open.set(true);
    await fixture.whenStable();
    expect(dialog.open).toBe(true);
    expect(find(`#${dialog.getAttribute('aria-labelledby') ?? ''}`).textContent).toBe('Sofá');
    expect(dialog.getAttribute('aria-describedby')).toBe('fala');

    find('dialog button').click();
    await fixture.whenStable();
    expect(dialog.open).toBe(false);
    expect(open()).toBe(false);
    expect(closes()).toBe(1);

    open.set(true);
    await fixture.whenStable();
    find('dialog .panel').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(open()).toBe(true);
    dialog.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(open()).toBe(false);
  });

  it('diálogo: texto que rola sem nada focável dentro entra no Tab', async () => {
    let measure: () => void = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(notify: () => void) {
          measure = notify;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    const content = find('dialog .content');
    const height = vi.spyOn(content, 'scrollHeight', 'get').mockReturnValue(0);
    const { open } = fixture.componentInstance;
    open.set(true);
    await fixture.whenStable();
    measure();
    await fixture.whenStable();
    expect(content.hasAttribute('tabindex')).toBe(false);

    height.mockReturnValue(900);
    measure();
    await fixture.whenStable();
    expect(content.getAttribute('tabindex')).toBe('0');
    expect(content.getAttribute('role')).toBe('group');
    expect(content.getAttribute('aria-labelledby')).toBe(
      find('dialog').getAttribute('aria-labelledby'),
    );

    content.append(document.createElement('button'));
    measure();
    await fixture.whenStable();
    expect(content.hasAttribute('tabindex')).toBe(false);
    open.set(false);
    await fixture.whenStable();
    vi.unstubAllGlobals();
  });

  it('snackbar: anuncia na região certa, roda a ação e some sozinho', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const snackbar = TestBed.inject(Snackbar);
    const run = vi.fn();
    snackbar.show('Foi para a Mochila!', { action: { label: 'Desfazer', run } });
    TestBed.tick();
    expect(find('[role="status"]').textContent).toBe('Foi para a Mochila!');
    expect(find('[role="alert"]').textContent).toBe('');
    find('.bar [pmButton]').click();
    expect(run).toHaveBeenCalledOnce();
    expect(snackbar.message()).toBeNull();

    snackbar.show('Deu ruim.', { tone: 'error' });
    TestBed.tick();
    expect(find('[role="alert"]').textContent).toBe('Deu ruim.');
    vi.advanceTimersByTime(10_000);
    expect(snackbar.message()).toBeNull();
    vi.useRealTimers();
    await fixture.whenStable();
  });

  it('snackbar: espera enquanto o convidado está nele e devolve o foco ao sair', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // O jsdom esconde o popover, que não sabe abrir, e o que está escondido não recebe foco.
    find('.region').removeAttribute('popover');
    const snackbar = TestBed.inject(Snackbar);
    const before = find('#save');
    before.focus();
    snackbar.show('Sofá saiu da Mochila.', { action: { label: 'Desfazer', run: vi.fn() } });
    TestBed.tick();
    vi.advanceTimersByTime(19_999);
    expect(snackbar.message()).not.toBeNull();

    find('.bar [pmButton]').focus();
    vi.advanceTimersByTime(60_000);
    expect(snackbar.message()).not.toBeNull();
    find('.bar [pmIconButton]').click();
    TestBed.tick();
    expect(snackbar.message()).toBeNull();
    expect(document.activeElement).toBe(before);

    snackbar.show('Foi para a Mochila!');
    TestBed.tick();
    find('.bar').dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(60_000);
    expect(snackbar.message()).not.toBeNull();
    find('.bar').dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(5000);
    expect(snackbar.message()).toBeNull();
    vi.useRealTimers();
    await fixture.whenStable();
  });

  it('sprite com fallback', () => {
    const sprite = find('pm-sprite[role="img"]');
    expect(sprite.getAttribute('aria-label')).toBe('Sofá');
    expect(sprite.querySelector('pm-icon')).not.toBeNull();
  });
});

describe('Motion', () => {
  function stubReducedMotion(matches: boolean): void {
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches }));
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('não anima nem esconde nada com movimento reduzido', async () => {
    stubReducedMotion(true);
    TestBed.configureTestingModule({
      providers: [{ provide: AudioService, useExisting: SilentAudio }],
    });
    const motion = TestBed.inject(Motion);
    expect(motion.reduced()).toBe(true);
    expect(motion.play(document.body, { opacity: 0 })).toBeNull();

    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const items = (fixture.nativeElement as HTMLElement).querySelectorAll('li');
    expect(Array.from(items, (item) => item.style.opacity)).toEqual(['', '']);
  });

  it('anima, limpa os estilos no fim e cancela ao destruir', async () => {
    stubReducedMotion(false);
    TestBed.configureTestingModule({
      providers: [{ provide: AudioService, useExisting: SilentAudio }],
    });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const [first, second] = (fixture.nativeElement as HTMLElement).querySelectorAll('li');
    expect(second?.getAttribute('style')).toContain('translateY');
    await vi.waitFor(
      () => {
        expect(first?.getAttribute('style') ?? '').toBe('');
        expect(second?.getAttribute('style') ?? '').toBe('');
      },
      { timeout: 4000 },
    );
    fixture.destroy();
  });
});
