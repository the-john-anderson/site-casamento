import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideAudio } from '../../core/audio/provide-audio';
import { CatalogStore } from '../../core/state/catalog.store';
import { catalogJson, muralEntryJson, problemJson } from '../../testing/fixtures';
import { Mural } from './mural';

const XSS = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>';

function entry(n: number, extra: object = {}): object {
  return {
    ...muralEntryJson,
    id: `0198a5b2-2222-7000-8000-${String(n).padStart(12, '0')}`,
    nickname: `Convidado ${n}`,
    ...extra,
  };
}

function feed(extra: object = {}): object {
  return { hall_of_fame: [], entries: [], next_before: null, ...extra };
}

describe('Mural', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<Mural>;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function open(body: object): Promise<void> {
    await fixture.whenStable();
    http.expectOne('/api/mural').flush(body);
    await settle();
  }

  function button(text: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((element) =>
      element.textContent.includes(text),
    );
    if (!found) {
      throw new Error(`Não achei "${text}"`);
    }
    return found;
  }

  function names(testId: string): string[] {
    return Array.from(root.querySelectorAll(`[data-testid="${testId}"] h3`), (heading) =>
      heading.textContent.trim(),
    );
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAudio(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Mural);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
  });

  afterEach(() => {
    root.remove();
    http.verify();
  });

  it('separa o Hall da Fama do mural comum, na ordem do servidor', async () => {
    await open(
      feed({
        hall_of_fame: [entry(1, { tier: 'legendary' }), entry(2, { tier: 'gold' })],
        entries: [entry(4), entry(3)],
      }),
    );
    expect(names('hall')).toEqual(['Convidado 1', 'Convidado 2']);
    expect(names('mural')).toEqual(['Convidado 4', 'Convidado 3']);
    const hall = root.querySelector('[data-testid="hall"]');
    const board = root.querySelector('[data-testid="mural"]');
    if (!hall || !board) {
      throw new Error('Faltou uma das listas');
    }
    expect(hall.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(root.querySelectorAll('.holo')).toHaveLength(1);
    expect(root.querySelector('.holo')?.closest('[data-tier]')?.getAttribute('data-tier')).toBe(
      'legendary',
    );
  });

  it('mostra HTML de convidado como texto', async () => {
    await open(feed({ entries: [entry(1, { nickname: XSS, message: XSS, item_names: [XSS] })] }));
    expect(names('mural')).toEqual([XSS]);
    expect(root.querySelector('.message')?.textContent).toBe(XSS);
    expect(root.querySelector('.gifts')?.textContent).toContain(XSS);
    expect(root.querySelector('script, img[src="x"], [onerror]')).toBeNull();
    expect('pwned' in window).toBe(false);
  });

  it('nunca mostra valor nem percentual, mesmo se a API mandar', async () => {
    const leaked = {
      amount: '1234.56',
      total: '1234.56',
      percent: '77.00',
      lines: [{ name: 'Sofá', amount: '1234.56', percent: '77.00' }],
    };
    await open(
      feed({
        paid_total: '1234.56',
        hall_of_fame: [entry(1, { tier: 'gold', ...leaked })],
        entries: [entry(2, leaked)],
      }),
    );
    const html = new XMLSerializer().serializeToString(root);
    expect(names('mural')).toEqual(['Convidado 2']);
    expect(html).not.toMatch(/1\.?234|77[.,%]|R\$/);
    expect(root.textContent).not.toContain('%');
  });

  it('usa o sprite do catálogo e resume muitos presentes', async () => {
    const loaded = TestBed.inject(CatalogStore).load();
    http.expectOne('/api/catalog').flush(catalogJson);
    await loaded;
    const item_names = ['Sofá da Soneca Lendária', 'Item aposentado', 'C', 'D', 'E'];
    await open(feed({ entries: [entry(1, { item_names }), entry(2, { item_names: [] })] }));
    expect(root.querySelector('.gifts img')?.getAttribute('src')).toBe(
      '/assets/sprites/sofa-soneca.webp',
    );
    expect(root.querySelectorAll('.gifts li')).toHaveLength(3);
    expect(root.querySelector('summary')?.textContent).toMatch(/e mais 2\s+presentes/);
    expect(root.querySelectorAll('.gifts')).toHaveLength(1);
  });

  it('preserva parágrafos, mas não deixa um recado de uma letra por linha tomar o mural', async () => {
    const column = Array.from('casamento').join('\n');
    await open(
      feed({ entries: [entry(1, { message: 'Oi\n\nTchau' }), entry(2, { message: column })] }),
    );
    const messages = Array.from(root.querySelectorAll('.message'), (node) => node.textContent);
    expect(messages).toEqual(['Oi\n\nTchau', 'c a s a m e n t o']);
    expect(root.querySelector('.message')?.getAttribute('dir')).toBe('auto');
  });

  it('carrega mais recados, avisa e leva o foco ao fim da lista', async () => {
    const cursor = '0198a5b2-2222-7000-8000-000000000002';
    await open(feed({ entries: [entry(3), entry(2)], next_before: cursor }));
    const more = button('Ver mais recados');
    more.focus();
    more.click();
    http.expectOne(`/api/mural?before=${cursor}`).flush(feed({ entries: [entry(1)] }));
    await settle();
    expect(names('mural')).toEqual(['Convidado 3', 'Convidado 2', 'Convidado 1']);
    expect(root.textContent).toContain('Mais 1 recado no mural.');
    expect(document.activeElement?.textContent).toContain('Fim do mural');
  });

  it('se falhar ao carregar mais, mantém os recados e o foco no botão', async () => {
    const cursor = '0198a5b2-2222-7000-8000-000000000002';
    await open(feed({ entries: [entry(2)], next_before: cursor }));
    const more = button('Ver mais recados');
    more.focus();
    more.click();
    http
      .expectOne(`/api/mural?before=${cursor}`)
      .flush(problemJson('internal', 500), { status: 500, statusText: 'Erro' });
    await settle();
    expect(names('mural')).toEqual(['Convidado 2']);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Detalhe de internal.');
    expect(button('Tentar de novo')).toBe(more);
    expect(document.activeElement).toBe(more);
    more.click();
    http.expectOne(`/api/mural?before=${cursor}`).flush(feed({ entries: [entry(1)] }));
    await settle();
    expect(names('mural')).toEqual(['Convidado 2', 'Convidado 1']);
  });

  it('refresh() troca os recados sem esvaziar a tela', async () => {
    await open(feed({ entries: [entry(1)] }));
    const refreshed = fixture.componentInstance.refresh();
    await fixture.whenStable();
    expect(names('mural')).toEqual(['Convidado 1']);
    http.expectOne('/api/mural').flush(feed({ entries: [entry(2), entry(1)] }));
    await refreshed;
    await settle();
    expect(names('mural')).toEqual(['Convidado 2', 'Convidado 1']);
  });

  it('convida a escrever quando está vazio', async () => {
    await fixture.whenStable();
    expect(root.textContent).toContain('Lendo os recados...');
    await open(feed());
    expect(root.textContent).toContain('grilo');
    expect(root.textContent).toContain('O pedestal está vago');
    expect(root.querySelector('a[href="/#lojinha"]')).not.toBeNull();
  });

  it('explica a falha e tenta de novo', async () => {
    await fixture.whenStable();
    http
      .expectOne('/api/mural')
      .flush(problemJson('internal', 500), { status: 500, statusText: 'Erro' });
    await settle();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Detalhe de internal.');
    button('Tentar de novo').click();
    http.expectOne('/api/mural').flush(feed({ entries: [entry(1)] }));
    await settle();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(names('mural')).toEqual(['Convidado 1']);
  });

  it('mostra uma prévia do Hall grande e pausa o brilho', async () => {
    const hall_of_fame = Array.from({ length: 14 }, (_, n) => entry(n + 1, { tier: 'legendary' }));
    await open(feed({ hall_of_fame }));
    expect(names('hall')).toHaveLength(12);
    button('Ver os 14 imortais').click();
    button('Pausar o brilho').click();
    await fixture.whenStable();
    expect(names('hall')).toHaveLength(14);
    expect(root.querySelector('.hall')?.hasAttribute('data-still')).toBe(true);
    expect(button('Ligar o brilho')).toBeTruthy();
  });
});

describe('Mural fora da tela', () => {
  it('só marca a animação holográfica como ativa enquanto ela aparece', async () => {
    const callbacks: ((visible: boolean) => void)[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(run: (entries: { isIntersecting: boolean }[]) => void) {
          callbacks.push((isIntersecting) => {
            run([{ isIntersecting }]);
          });
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAudio(),
      ],
    });
    const fixture = TestBed.createComponent(Mural);
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/mural')
      .flush(feed({ hall_of_fame: [entry(1, { tier: 'legendary' })] }));
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    const holo = (fixture.nativeElement as HTMLElement).querySelector('.holo');
    expect(holo?.hasAttribute('data-onscreen')).toBe(false);
    callbacks.forEach((notify) => {
      notify(true);
    });
    expect(holo?.hasAttribute('data-onscreen')).toBe(true);
    callbacks.forEach((notify) => {
      notify(false);
    });
    expect(holo?.hasAttribute('data-onscreen')).toBe(false);
    fixture.destroy();
    vi.unstubAllGlobals();
  });
});
