import { ViewportScroller } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MOCK_PLATFORM_LOCATION_CONFIG } from '@angular/common/testing';
import { TestBed } from '@angular/core/testing';
import {
  provideRouter,
  Router,
  RouteReuseStrategy,
  withComponentInputBinding,
} from '@angular/router';

import { App } from './app';
import { HomeReuse, routes } from './app.routes';
import { provideAudio } from './core/audio/provide-audio';
import { cents } from './core/money/money';
import { SectionScroller } from './core/stage/section-scroller';
import { Stage } from './core/stage/stage';
import { MochilaStore } from './core/state/mochila.store';
import { catalogJson, muralEntryJson, ORDER_ID, orderJson, problemJson } from './testing/fixtures';

/** O que fica por baixo da tela PRESS START, fora do conteúdo da página. */
const SHELL = ['a.skip', 'app-pills', 'app-footer', 'pm-snackbar-region'];

describe('App', () => {
  let http: HttpTestingController;

  async function open(url: string): Promise<HTMLElement> {
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl(url);
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }

  function byText(root: HTMLElement, text: string): HTMLElement {
    const found = Array.from(root.querySelectorAll<HTMLElement>('button, a')).find((element) =>
      element.textContent.includes(text),
    );
    if (!found) {
      throw new Error(`Não achei "${text}"`);
    }
    return found;
  }

  async function start(root: HTMLElement): Promise<void> {
    byText(root, 'Clique aqui para começar').click();
    await settle();
  }

  function covered(root: HTMLElement): boolean[] {
    return SHELL.map((selector) => {
      const element = root.querySelector(selector);
      return element?.hasAttribute('hidden') === true && element.hasAttribute('inert');
    });
  }

  beforeEach(() => {
    // O jsdom não implementa <dialog> modal nem window.scrollTo.
    HTMLDialogElement.prototype.showModal = function (): void {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (): void {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    sessionStorage.clear();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(routes, withComponentInputBinding()),
        { provide: RouteReuseStrategy, useExisting: HomeReuse },
        { provide: ViewportScroller, useExisting: SectionScroller },
        provideAudio(),
      ],
    });
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each(['/', '/lojinha', '/mural'])(
    'em %s abre com Press Start, com todo o resto escondido e inerte',
    async (url) => {
      const root = await open(url);
      expect(root.querySelector('[data-testid="press-start"]')).not.toBeNull();
      expect(root.querySelector('[data-scroll-lock]')).not.toBeNull();
      expect(root.querySelector('[inert] app-shop')).not.toBeNull();
      expect(covered(root)).toEqual([true, true, true, true]);
      await start(root);
      expect(root.querySelector('[data-testid="press-start"]')).toBeNull();
      expect(root.querySelector('[data-scroll-lock]')).toBeNull();
      expect(root.querySelector('[inert]')).toBeNull();
      expect(covered(root)).toEqual([false, false, false, false]);
    },
  );

  it('segue a ordem História, Mural, Lojinha e rodapé', async () => {
    const root = await open('/');
    const parts = root.querySelectorAll('#historia, #mural, #lojinha, app-footer');
    expect(Array.from(parts, ({ id, localName }) => id || localName)).toEqual([
      'historia',
      'mural',
      'lojinha',
      'app-footer',
    ]);
  });

  it('em /lojinha vai para a seção depois do Start e conta o presente na pílula', async () => {
    const root = await open('/lojinha');
    document.body.append(root);
    await start(root);
    expect(document.activeElement?.id).toBe('shop-title');
    expect(TestBed.inject(Stage).section()).toBe('lojinha');
    http.expectOne('/api/catalog').flush(catalogJson);
    http
      .expectOne('/api/mural')
      .flush({ hall_of_fame: [], entries: [muralEntryJson], next_before: null });
    await settle();
    expect(root.textContent).toContain('Sofá da Soneca Lendária');
    expect(root.textContent).toContain('Tia do Pavê');
    byText(root, 'Quero dar').click();
    await settle();
    byText(root, 'Pôr na Mochila').click();
    await settle();
    expect(root.querySelector('[data-testid="bag-pill"] .sr-only')?.textContent).toBe(
      'Mochila, 1 presente',
    );
    expect(TestBed.inject(MochilaStore).total()).toBe(112_000);
  });

  it('troca de seção sem recriar a página nem buscar o mural de novo', async () => {
    const root = await open('/mural');
    await start(root);
    http.expectOne('/api/mural').flush({ hall_of_fame: [], entries: [], next_before: null });
    const home = root.querySelector('app-home');
    byText(root, 'Lojinha').click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/#lojinha');
    expect(document.title).toContain('John & Laila');
    expect(root.querySelector('app-home')).toBe(home);
    http.expectNone('/api/mural');
  });

  it('mostra o erro da lojinha e do mural', async () => {
    const root = await open('/lojinha');
    const failure = { status: 500, statusText: 'Erro' };
    http.expectOne('/api/catalog').flush(problemJson('internal', 500), failure);
    http.expectOne('/api/mural').flush(problemJson('internal', 500), failure);
    await settle();
    expect(root.querySelectorAll('app-home [role="alert"]')).toHaveLength(2);
  });

  it('mostra a Mochila e deixa tirar itens', async () => {
    TestBed.inject(MochilaStore).put('kit-ifood', cents(1400));
    const root = await open('/mochila');
    http.expectOne('/api/catalog').flush(catalogJson);
    await settle();
    expect(root.textContent).toContain('R$\u00a014,00');
    expect(root.querySelector('[data-testid="site-footer"]')).not.toBeNull();
    byText(root, 'Tirar da Mochila').click();
    await settle();
    expect(root.textContent).toContain('Só tem vento');
  });

  it('acompanha o pedido e o painel', async () => {
    const root = await open(`/pedido/${ORDER_ID}`);
    http.expectOne(`/api/orders/${ORDER_ID}`).flush({ ...orderJson, status: 'paid' });
    await settle();
    expect(root.textContent).toContain('Level Up');

    await TestBed.inject(Router).navigateByUrl('/admin');
    http
      .expectOne('/api/admin/summary')
      .flush(problemJson('unauthorized', 401), { status: 401, statusText: 'Unauthorized' });
    await settle();
    expect(root.textContent).toContain('Detalhe de unauthorized.');
  });

  it('tem página para rota desconhecida e pulo para o conteúdo', async () => {
    const root = await open('/mato-alto');
    expect(root.textContent).toContain('Esta rota não está no mapa');
    expect(root.querySelector('[data-testid="site-footer"]')).not.toBeNull();
    document.body.append(root);
    byText(root, 'Pular para o conteúdo').click();
    expect(document.activeElement?.id).toBe('conteudo');
  });

  it('não perde o foco quando a pílula clicada some com a troca de página', async () => {
    const root = await open('/');
    document.body.append(root);
    await start(root);
    const bag = byText(root, 'Mochila');
    bag.focus();
    bag.click();
    await vi.waitFor(async () => {
      await settle();
      expect(TestBed.inject(Router).url).toBe('/mochila');
      expect(bag.isConnected).toBe(false);
    });
    expect(document.activeElement?.id).toBe('conteudo');
  });

  it.each([
    ['/termos', 'page'],
    ['/mochila', 'bag'],
    ['/mural?de=convite', 'home'],
  ])('desenha as pílulas de %s já no primeiro render, sem piscar', (url, place) => {
    TestBed.overrideProvider(MOCK_PLATFORM_LOCATION_CONFIG, {
      useValue: { startUrl: `http://localhost${url}` },
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const pills = (fixture.nativeElement as HTMLElement).querySelector('app-pills');
    expect(pills?.getAttribute('data-place')).toBe(place);
  });
});
