import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';

import { App } from './app';
import { routes } from './app.routes';
import { provideAudio } from './core/audio/provide-audio';
import { cents } from './core/money/money';
import { MochilaStore } from './core/state/mochila.store';
import { catalogJson, muralEntryJson, ORDER_ID, orderJson, problemJson } from './testing/fixtures';

describe('App', () => {
  let http: HttpTestingController;

  async function open(url: string): Promise<HTMLElement> {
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

  beforeEach(() => {
    // O jsdom não implementa <dialog> modal.
    HTMLDialogElement.prototype.showModal = function (): void {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (): void {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(routes, withComponentInputBinding()),
        provideAudio(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  it('abre com Press Start, com o mudo disponível e o resto inerte', async () => {
    const root = await open('/');
    expect(root.querySelector('[inert] app-shop')).not.toBeNull();
    const mute = byText(root, 'Mudo');
    expect(mute.closest('[inert]')).toBeNull();
    mute.click();
    byText(root, 'PRESS START').click();
    await settle();
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('[inert]')).toBeNull();
    expect(root.querySelector('[data-scroll-lock]')).toBeNull();
  });

  it('lista a lojinha e põe um item na Mochila, contando na barra', async () => {
    const root = await open('/lojinha');
    expect(root.querySelector('[data-scroll-lock]')).toBeNull();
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
    expect(root.querySelector('.bag .sr-only')?.textContent).toBe('Mochila, 1 presente');
    expect(TestBed.inject(MochilaStore).total()).toBe(112_000);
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
    document.body.append(root);
    byText(root, 'Pular para o conteúdo').click();
    expect(document.activeElement?.id).toBe('conteudo');
  });
});
