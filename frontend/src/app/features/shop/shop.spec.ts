import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { catalogDecoder, type CatalogItem } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { SilentAudio } from '../../core/audio/silent-audio';
import { cents } from '../../core/money/money';
import { SectionScroller } from '../../core/stage/section-scroller';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { Motion } from '../../shared';
import { catalogJson } from '../../testing/fixtures';
import { cheapestItems } from './cheapest';
import { ItemDialog } from './item-dialog';
import { Shop } from './shop';

const catalog = catalogDecoder(catalogJson, '');

function stubDialog(): void {
  HTMLDialogElement.prototype.showModal = function (): void {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (): void {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
}

@Component({
  imports: [ItemDialog],
  template: `<app-item-dialog [item]="item()" [(open)]="open" />`,
})
class ItemDialogHost {
  readonly item = signal<CatalogItem | null>(catalog.items[0] ?? null);
  readonly open = signal(true);
}

describe('cheapestItems', () => {
  it('escolhe o menor preço e mantém todos os empatados na ordem das categorias', () => {
    expect(cheapestItems(null)).toEqual([]);
    expect(cheapestItems(catalog).map((item) => item.id)).toEqual(['kit-ifood']);

    const tied = catalogDecoder(
      {
        ...catalogJson,
        items: [
          { ...catalogJson.items[1], id: 'barato-cozinha', category_id: 'cozinha', price: '30.00' },
          { ...catalogJson.items[0], id: 'barato-sala-1', category_id: 'sala', price: '30.00' },
          { ...catalogJson.items[0], id: 'barato-sala-2', category_id: 'sala', price: '30.00' },
          { ...catalogJson.items[0], id: 'caro', category_id: 'sala', price: '500.00' },
        ],
      },
      '',
    );
    expect(cheapestItems(tied).map((item) => item.id)).toEqual([
      'barato-sala-1',
      'barato-sala-2',
      'barato-cozinha',
    ]);
  });
});

describe('ItemDialog', () => {
  let fixture: ComponentFixture<ItemDialogHost>;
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
    fixture = TestBed.createComponent(ItemDialogHost);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  }

  beforeEach(() => {
    localStorage.clear();
    stubDialog();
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

  it('slider e chips tocam moedinha sem clique dobrado e sincronizam campo e legenda', async () => {
    const audio = TestBed.inject(SilentAudio);
    const coin = vi.spyOn(audio, 'playCoin');
    const play = vi.spyOn(audio, 'play');
    await open();
    await enter(slider(), '10');
    expect(coin).toHaveBeenCalledWith(10);
    expect(field().value).toBe('320,00');
    expect(query('.chips button[aria-pressed=true]').textContent).toContain('Cota Básica');

    const povoChip = Array.from(root.querySelectorAll<HTMLButtonElement>('.chips button')).find(
      (btn) => btn.textContent.includes('Escolha do Povo'),
    );
    if (!povoChip) {
      throw new Error('Faltou chip Escolha do Povo');
    }
    povoChip.click();
    await fixture.whenStable();
    expect(coin).toHaveBeenCalledWith(35);
    expect(play).not.toHaveBeenCalledWith('click');

    await enter(slider(), '100');
    expect(query('[data-testid=caption]').textContent).toBe('Sofá inteiro!');
  });

  it('Overkill digitado mostra a piada, toca a minifanfarra e vai para a Mochila com add-to-bag', async () => {
    const audio = TestBed.inject(AudioService);
    const play = vi.spyOn(audio, 'play');
    const coin = vi.spyOn(audio, 'playCoin');
    await open();
    await enter(field(), '3.200,01');
    expect(query('[data-testid=caption]').textContent).toBe('O sofá ganhou um sofá.');
    expect(root.textContent).toContain('Conquista secreta!');
    expect(coin).toHaveBeenCalledTimes(1);
    expect(coin.mock.calls[0]?.[0]).toBeGreaterThan(100);
    await enter(field(), '4.000');
    confirm().click();
    await fixture.whenStable();
    expect(TestBed.inject(MochilaStore).amountOf('sofa-soneca')).toBe(400_000);
    expect(fixture.componentInstance.open()).toBe(false);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('add-to-bag');
  });

  it('fechar pelo botão X ou Esc toca back uma vez, sem click dobrado', async () => {
    const play = vi.spyOn(TestBed.inject(SilentAudio), 'play');
    await open();
    query('pm-dialog header button').click();
    await fixture.whenStable();
    expect(fixture.componentInstance.open()).toBe(false);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('back');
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

describe('Shop (cartaz 21x, sons e modo Tô sem dinheiro)', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<Shop>;
  let root: HTMLElement;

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

  async function loadCatalog(body: object = catalogJson): Promise<void> {
    const loading = TestBed.inject(CatalogStore).load();
    http.expectOne('/api/catalog').flush(body);
    await loading;
    await fixture.whenStable();
  }

  beforeEach(() => {
    localStorage.clear();
    stubDialog();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AudioService, useExisting: SilentAudio },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Shop);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
  });

  afterEach(() => {
    root.remove();
    http.verify();
  });

  it('mostra o cartaz de 21x já antes do catálogo carregar, acima das categorias e sem bandeiras', async () => {
    await fixture.whenStable();
    const poster = query('[data-testid="installments-poster"]');
    expect(poster.textContent).toContain('PARCELE EM ATÉ 21x SEM JUROS!');
    expect(poster.textContent).toContain('os noivos assumem os juros');
    expect(poster.textContent).not.toMatch(/visa|master|elo|amex|hiper|bandeira/i);

    await loadCatalog({
      ...catalogJson,
      payment: { ...catalogJson.payment, max_installments: 18 },
    });
    expect(poster.textContent).toContain('PARCELE EM ATÉ 18x SEM JUROS!');

    const nav = query('nav.aisles');
    expect(poster.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('abrir ficha de produto toca inspect sem click dobrado e categorias deslizam com click', async () => {
    await loadCatalog();
    const play = vi.spyOn(TestBed.inject(SilentAudio), 'play');

    const follow = vi.spyOn(TestBed.inject(SectionScroller), 'follow').mockReturnValue();
    const catLink = Array.from(root.querySelectorAll<HTMLAnchorElement>('nav.aisles a')).find(
      (link) => link.textContent.includes('Cozinha'),
    );
    if (!catLink) {
      throw new Error('Faltou categoria Cozinha');
    }
    catLink.click();
    expect(play).toHaveBeenCalledWith('click');
    expect(follow).toHaveBeenCalledExactlyOnceWith(
      expect.any(MouseEvent),
      'secao-cozinha',
      'smooth',
    );

    // No celular a fila rola para o lado: só o foco do teclado traz o link inteiro.
    const show = vi.fn();
    catLink.scrollIntoView = show;
    const byKeyboard = vi.spyOn(catLink, 'matches').mockReturnValue(false);
    catLink.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(show).not.toHaveBeenCalled();
    byKeyboard.mockReturnValue(true);
    catLink.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(show).toHaveBeenCalledExactlyOnceWith({
      behavior: 'instant',
      block: 'nearest',
      inline: 'center',
    });

    play.mockClear();
    queryAs('app-item-card button.cta', HTMLButtonElement).click();
    await fixture.whenStable();
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('inspect');
  });

  it('modo Tô sem dinheiro toca broke sem click dobrado, pré-seleciona o mais barato no piso e conclui em 1 clique', async () => {
    vi.spyOn(TestBed.inject(Motion), 'reduced').mockReturnValue(true);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const play = vi.spyOn(TestBed.inject(SilentAudio), 'play');

    await loadCatalog({
      ...catalogJson,
      immortal_tiers: [
        { id: 'common', name: 'Recado Comum', price: '2.50', description: 'No mural.' },
        ...catalogJson.immortal_tiers.slice(1),
      ],
    });

    // Mesmo se a Mochila já cobrir o piso, o campo deve começar no piso (R$ 5,00).
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(50_000));

    const pill = queryAs('[data-testid="broke-mode"]', HTMLButtonElement);
    expect(pill.textContent).toContain('Tô sem dinheiro');
    pill.click();
    await fixture.whenStable();

    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('broke');

    const dialog = queryAs('[data-testid="broke-dialog"] dialog', HTMLDialogElement);
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('MODO SOBREVIVÊNCIA ATIVADO');
    expect(dialog.textContent).toContain('R$\u00a02,50');
    expect(dialog.textContent).toContain('Kit Emergência Queimei o Jantar');
    expect(dialog.textContent).toContain(
      '100% honestidade financeira — vale ouro no coração dos noivos',
    );
    expect(dialog.querySelector('.rpg-typed')?.textContent).toContain('guerreiro do fim do mês');
    expect(dialog.textContent).not.toMatch(/av[oó]|div[oó]rc|separa|pens[aã]o/i);

    const amountInput = queryAs('[data-testid="broke-amount"] input', HTMLInputElement);
    expect(amountInput.value).toBe('5,00');

    play.mockClear();
    queryAs('[data-testid="broke-confirm"]', HTMLButtonElement).click();
    await fixture.whenStable();

    expect(TestBed.inject(MochilaStore).amountOf('kit-ifood')).toBe(500);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('add-to-bag');
    expect(dialog.open).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/mochila');
  });

  it('trata valor abaixo do piso, valor inválido, item já na Mochila e cancelamento com back', async () => {
    vi.spyOn(TestBed.inject(Motion), 'reduced').mockReturnValue(true);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const play = vi.spyOn(TestBed.inject(SilentAudio), 'play');
    await loadCatalog();

    // Item mais barato já está na Mochila com R$ 20,00: ainda assim começa no piso (R$ 5,00).
    TestBed.inject(MochilaStore).put('kit-ifood', cents(2000));
    queryAs('[data-testid="broke-mode"]', HTMLButtonElement).click();
    await fixture.whenStable();

    const dialog = queryAs('[data-testid="broke-dialog"] dialog', HTMLDialogElement);
    expect(dialog.textContent).toContain('já está na sua Mochila com R$\u00a020,00');
    const amountInput = queryAs('[data-testid="broke-amount"] input', HTMLInputElement);
    expect(amountInput.value).toBe('5,00');

    // Abaixo do piso não entra nem fecha.
    await enter(amountInput, '2,00');
    queryAs('[data-testid="broke-confirm"]', HTMLButtonElement).click();
    await fixture.whenStable();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('menos que R$\u00a05,00');
    expect(TestBed.inject(MochilaStore).amountOf('kit-ifood')).toBe(2000);
    expect(navigate).not.toHaveBeenCalled();

    // Valor inválido também bloqueia.
    await enter(amountInput, 'nada');
    queryAs('[data-testid="broke-confirm"]', HTMLButtonElement).click();
    await fixture.whenStable();
    expect(dialog.textContent).toContain('Digite um valor em reais');

    // Cancelar fecha tocando apenas `back`.
    play.mockClear();
    queryAs('.buttons button', HTMLButtonElement).click();
    await fixture.whenStable();
    expect(dialog.open).toBe(false);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('back');

    // Reabrir e confirmar valor editado acima do piso atualiza a Mochila.
    queryAs('[data-testid="broke-mode"]', HTMLButtonElement).click();
    await fixture.whenStable();
    const reopenedInput = queryAs('[data-testid="broke-amount"] input', HTMLInputElement);
    await enter(reopenedInput, '12,50');
    expect(dialog.textContent).toContain('Opa, sobrou um troco!');
    queryAs('[data-testid="broke-confirm"]', HTMLButtonElement).click();
    await fixture.whenStable();
    expect(TestBed.inject(MochilaStore).amountOf('kit-ifood')).toBe(1250);
    expect(navigate).toHaveBeenCalledWith('/mochila');
  });

  it('escreve a fala aos poucos, completa com um toque e dá o texto inteiro ao leitor de tela', async () => {
    await loadCatalog();
    queryAs('[data-testid="broke-mode"]', HTMLButtonElement).click();
    await fixture.whenStable();
    const full = query('.rpg-copy .sr-only').textContent;
    expect(full).toContain('no valor mínimo aceito pelo banco');
    expect(query('.rpg-text').getAttribute('aria-hidden')).toBe('true');
    expect(query('.rpg-typed').textContent.length).toBeLessThan(full.length);
    query('.rpg-box').click();
    expect(query('.rpg-typed').textContent).toBe(full);
  });

  it('trata Mochila cheia e empate de preço no catálogo', async () => {
    vi.spyOn(TestBed.inject(Motion), 'reduced').mockReturnValue(true);
    const tiedCatalog = {
      ...catalogJson,
      limits: { ...catalogJson.limits, max_lines: 1 },
      items: [
        { ...catalogJson.items[0], id: 'caro', price: '3200.00' },
        {
          ...catalogJson.items[1],
          id: 'empate-cozinha',
          category_id: 'cozinha',
          name: 'Miojo Gourmet',
          price: '30.00',
        },
        {
          ...catalogJson.items[0],
          id: 'empate-sala',
          category_id: 'sala',
          name: 'Almofada Avulsa',
          price: '30.00',
        },
      ],
    };
    await loadCatalog(tiedCatalog);
    TestBed.inject(MochilaStore).put('caro', cents(10_000));

    queryAs('[data-testid="broke-mode"]', HTMLButtonElement).click();
    await fixture.whenStable();

    const dialog = queryAs('[data-testid="broke-dialog"] dialog', HTMLDialogElement);
    // Empate: Sala vem antes de Cozinha na ordem das categorias, e ambos aparecem para escolha.
    expect(dialog.querySelector('.pick h3')?.textContent).toBe('Almofada Avulsa');
    const tieButtons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.ties button'));
    expect(tieButtons.map((btn) => btn.textContent.trim())).toEqual([
      'Almofada Avulsa',
      'Miojo Gourmet',
    ]);
    tieButtons[1]?.click();
    await fixture.whenStable();
    expect(dialog.querySelector('.pick h3')?.textContent).toBe('Miojo Gourmet');

    // Mochila cheia (max_lines = 1 ocupado por 'caro'): alerta dentro do diálogo e não fecha.
    queryAs('[data-testid="broke-confirm"]', HTMLButtonElement).click();
    await fixture.whenStable();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('Mochila encheu');
  });
});
