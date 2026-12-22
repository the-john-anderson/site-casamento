import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';

import { catalogDecoder, type CatalogItem } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { SilentAudio } from '../../core/audio/silent-audio';
import { cents } from '../../core/money/money';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { catalogJson } from '../../testing/fixtures';
import { ItemDialog } from './item-dialog';

const catalog = catalogDecoder(catalogJson, '');

@Component({
  imports: [ItemDialog],
  template: `<app-item-dialog [item]="item()" [(open)]="open" />`,
})
class Host {
  readonly item = signal<CatalogItem | null>(catalog.items[0] ?? null);
  readonly open = signal(true);
}

describe('ItemDialog', () => {
  let fixture: ComponentFixture<Host>;
  let root: HTMLElement;

  const slider = (): HTMLInputElement => queryAs('input[type=range]', HTMLInputElement);
  const field = (): HTMLInputElement => queryAs('pm-text-field input', HTMLInputElement);
  const confirm = (): HTMLElement => query('[data-testid=confirm-item]');

  function queryAs<T extends HTMLElement>(selector: string, type: new () => T): T {
    const element = root.querySelector(selector);
    if (!(element instanceof type)) {
      throw new Error(`Não achei ${selector}`);
    }
    return element;
  }

  const query = (selector: string): HTMLElement => queryAs(selector, HTMLElement);

  async function enter(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
  }

  async function open(): Promise<void> {
    fixture = TestBed.createComponent(Host);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  }

  beforeEach(() => {
    localStorage.clear();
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
    vi.spyOn(TestBed.inject(CatalogStore), 'catalog').mockReturnValue(catalog);
  });

  it('abre no percentual padrão, com valor e legenda para leitor de tela', async () => {
    await open();
    expect(slider().value).toBe('35');
    expect(field().value).toBe('1.120,00');
    expect(slider().getAttribute('aria-valuetext')).toBe(
      'R$\u00a01.120,00, 35% do presente. Um botão do sofá.',
    );
  });

  it('slider toca moedinha e sincroniza campo, legenda e chips', async () => {
    const coin = vi.spyOn(TestBed.inject(SilentAudio), 'playCoin');
    await open();
    await enter(slider(), '10');
    expect(coin).toHaveBeenCalledWith(10);
    expect(field().value).toBe('320,00');
    expect(query('[pmChip][aria-pressed=true]').textContent).toContain('Cota Básica');
    await enter(slider(), '100');
    expect(query('[data-testid=caption]').textContent).toBe('Sofá inteiro!');
  });

  it('Overkill digitado mostra a piada e vai para a Mochila', async () => {
    await open();
    await enter(field(), '4.000');
    expect(query('[data-testid=caption]').textContent).toBe('O sofá ganhou um sofá.');
    expect(root.textContent).toContain('Conquista secreta!');
    confirm().click();
    await fixture.whenStable();
    expect(TestBed.inject(MochilaStore).amountOf('sofa-soneca')).toBe(400_000);
    expect(fixture.componentInstance.open()).toBe(false);
  });

  it('valor ilegível não entra na Mochila e mostra o erro', async () => {
    await open();
    await enter(field(), 'muito');
    confirm().click();
    await fixture.whenStable();
    expect(TestBed.inject(MochilaStore).isEmpty()).toBe(true);
    expect(root.textContent).toContain('Digite um valor em reais');
  });

  it('apagar um valor Overkill tira a conquista e o percentual da tela', async () => {
    await open();
    await enter(field(), '9999');
    expect(query('.percent').textContent).toContain('>100%');
    await enter(field(), '0');
    expect(query('.percent').textContent.trim()).toBe('--%');
    expect(root.textContent).not.toContain('Conquista secreta!');
    expect(slider().value).toBe('1');
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^Sem valor\./);
  });

  it('item que já está na Mochila abre com o valor dele', async () => {
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(5000));
    await open();
    expect(field().value).toBe('50,00');
    expect(confirm().textContent).toContain('Salvar na Mochila');
  });

  it('avisa dentro do diálogo quando a Mochila passa do limite', async () => {
    TestBed.inject(MochilaStore).put('kit-ifood', cents(4_999_000));
    await open();
    confirm().click();
    await fixture.whenStable();
    expect(query('[role=alert]').textContent).toContain('passa do máximo');
    expect(fixture.componentInstance.open()).toBe(true);
  });
});
