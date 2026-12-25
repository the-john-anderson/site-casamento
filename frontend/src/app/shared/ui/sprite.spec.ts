import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';

import { itemSprite } from '../art/item-sprites';
import { ITEM_ART_LOADER, Sprite } from './sprite';

@Component({
  imports: [Sprite],
  template: `
    <pm-sprite [name]="name()" [alt]="alt()" [size]="size()" />
    <pm-sprite name="air-fryer" />
  `,
})
class SpriteHost {
  readonly name = signal('sofa-soneca');
  readonly alt = signal('Sofá da Soneca Lendária');
  readonly size = signal(128);
}

describe('pm-sprite', () => {
  let fixture: ComponentFixture<SpriteHost>;

  function create(load?: () => Promise<{ itemSprite: typeof itemSprite }>): SpriteHost {
    if (load) {
      TestBed.configureTestingModule({ providers: [{ provide: ITEM_ART_LOADER, useValue: load }] });
    }
    fixture = TestBed.createComponent(SpriteHost);
    return fixture.componentInstance;
  }

  /** O primeiro `pm-sprite`; o segundo só existe para provar que o carregamento é um só. */
  function sprite(): HTMLElement {
    const element = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('pm-sprite');
    if (!element) {
      throw new Error('pm-sprite ausente');
    }
    return element;
  }

  function drawnColors(): (string | null)[] {
    return Array.from(sprite().querySelectorAll(':scope > svg > path'), (path) =>
      path.getAttribute('fill'),
    );
  }

  function colorsOf(name: string): string[] | undefined {
    return itemSprite(name)?.map(({ color }) => color);
  }

  it('desenha o produto em pixels nítidos, com um traço por cor', async () => {
    create();
    await fixture.whenStable();

    const svg = sprite().querySelector(':scope > svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 32 32');
    expect(svg?.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(drawnColors()).toEqual(colorsOf('sofa-soneca'));
    expect(sprite().querySelector('pm-icon')).toBeNull();
  });

  it('só é imagem para o leitor de tela quando tem texto alternativo', async () => {
    const host = create();
    await fixture.whenStable();
    expect(sprite().getAttribute('role')).toBe('img');
    expect(sprite().getAttribute('aria-label')).toBe('Sofá da Soneca Lendária');
    expect(sprite().hasAttribute('aria-hidden')).toBe(false);

    host.alt.set('');
    await fixture.whenStable();
    expect(sprite().hasAttribute('role')).toBe(false);
    expect(sprite().hasAttribute('aria-label')).toBe(false);
    expect(sprite().getAttribute('aria-hidden')).toBe('true');
  });

  it('troca o desenho e o tamanho junto com as entradas', async () => {
    const host = create();
    await fixture.whenStable();

    host.name.set('panela-de-pressao');
    host.size.set(32);
    await fixture.whenStable();
    expect(drawnColors()).toEqual(colorsOf('panela-de-pressao'));
    expect(sprite().style.getPropertyValue('--sprite-size')).toBe('32px');
  });

  it('mostra o pacote de presente quando o produto não tem desenho', async () => {
    create().name.set('produto-novo');
    await fixture.whenStable();

    expect(drawnColors()).toEqual([]);
    expect(sprite().querySelector('pm-icon')).not.toBeNull();
  });

  it('baixa os desenhos uma vez para todos e não pisca o pacote enquanto espera', async () => {
    const art = Promise.withResolvers<{ itemSprite: typeof itemSprite }>();
    const load = vi.fn(() => art.promise);
    create(load);
    fixture.detectChanges();
    expect(sprite().childElementCount).toBe(0);

    art.resolve({ itemSprite });
    await fixture.whenStable();
    expect(drawnColors()).toEqual(colorsOf('sofa-soneca'));
    expect(load).toHaveBeenCalledOnce();
  });

  it('fica com o pacote de presente se os desenhos não chegarem', async () => {
    create(() => Promise.reject(new Error('sem rede')));
    await fixture.whenStable();

    expect(sprite().querySelector('pm-icon')).not.toBeNull();
  });
});
