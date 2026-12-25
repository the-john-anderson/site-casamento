import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { AudioService } from '../core/audio/audio-service';
import { SilentAudio } from '../core/audio/silent-audio';
import { cents } from '../core/money/money';
import { SectionScroller } from '../core/stage/section-scroller';
import { Stage } from '../core/stage/stage';
import { MOCHILA_STORAGE_KEY, MochilaStore } from '../core/state/mochila.store';
import { Motion } from '../shared';
import { Pills, type Place } from './pills';

describe('Pills', () => {
  let fixture: ComponentFixture<Pills>;
  let root: HTMLElement;
  const reduced = signal(false);
  const play = vi.fn<Motion['play']>(() => null);

  function open(place: Place = 'home'): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AudioService, useExisting: SilentAudio },
        { provide: Motion, useValue: { reduced, play } },
      ],
    });
    fixture = TestBed.createComponent(Pills);
    fixture.componentRef.setInput('place', place);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  }

  /** O nome que o leitor de tela diria: o texto, sem o que é só desenho. */
  function named(selector: string, name: string): HTMLElement {
    const found = Array.from(root.querySelectorAll<HTMLElement>(selector)).find((element) => {
      const copy = element.cloneNode(true) as Element;
      copy.querySelectorAll('[aria-hidden]').forEach((hidden) => {
        hidden.remove();
      });
      return copy.textContent.trim() === name;
    });
    if (!found) {
      throw new Error(`Não achei "${name}"`);
    }
    return found;
  }

  const current = (): string[] =>
    Array.from(root.querySelectorAll('nav [aria-current="true"]'), (link) => link.textContent);

  beforeEach(() => {
    localStorage.clear();
    reduced.set(false);
    play.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('leva às três seções, na ordem da página, e marca a que está na tela', () => {
    open();
    const links = Array.from(root.querySelectorAll('nav .dock a'));
    expect(root.querySelector('nav')?.getAttribute('aria-label')).toBe('Navegação principal');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['História', '/#historia'],
      ['Mural', '/#mural'],
      ['Lojinha', '/#lojinha'],
    ]);
    const thumb = root.querySelector<HTMLElement>('.thumb');
    expect([current(), thumb?.classList.contains('shown')]).toEqual([[], false]);
    TestBed.inject(Stage).section.set('mural');
    fixture.detectChanges();
    expect([current(), thumb?.classList.contains('shown')]).toEqual([['Mural'], true]);
    expect(thumb?.style.getPropertyValue('--index')).toBe('1');
  });

  it('no clique desliza até a seção e põe o fragmento na URL, um clique de som por vez', async () => {
    open();
    const glide = vi.spyOn(TestBed.inject(SectionScroller), 'glideTo').mockReturnValue();
    const sound = vi.spyOn(TestBed.inject(SilentAudio), 'play');
    named('a', 'Mural').click();
    await fixture.whenStable();
    expect(glide).toHaveBeenLastCalledWith('mural', 'smooth');
    expect(TestBed.inject(Router).url).toBe('/#mural');
    expect(sound).toHaveBeenCalledExactlyOnceWith('click');
    reduced.set(true);
    named('a', 'Lojinha').click();
    expect(glide).toHaveBeenLastCalledWith('lojinha', 'instant');
  });

  it('deixa Ctrl+clique abrir em outra aba', () => {
    open();
    const glide = vi.spyOn(TestBed.inject(SectionScroller), 'glideTo').mockReturnValue();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    named('a', 'Mural').dispatchEvent(click);
    expect([click.defaultPrevented, glide.mock.calls.length]).toEqual([false, 0]);
  });

  it('conta os presentes e comemora só os que entram agora', () => {
    localStorage.setItem(
      MOCHILA_STORAGE_KEY,
      JSON.stringify({ version: '1', lines: [{ item_id: 'sofa', amount_cents: 5000 }] }),
    );
    open();
    const mochila = TestBed.inject(MochilaStore);
    const bag = named('a', 'Mochila, vazia');
    expect([bag.getAttribute('href'), bag.dataset['testid']]).toEqual(['/mochila', 'bag-pill']);
    mochila.restore();
    fixture.detectChanges();
    expect(named('a', 'Mochila, 1 presente')).toBe(bag);
    expect(play).not.toHaveBeenCalled();
    mochila.put('kit-ifood', cents(2500));
    fixture.detectChanges();
    expect(named('a', 'Mochila, 2 presentes')).toBe(bag);
    expect(bag.querySelector('.badge')?.textContent).toBe('2');
    expect(play).toHaveBeenCalledTimes(1);
    mochila.remove('sofa');
    fixture.detectChanges();
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('desliga tudo no Mudo e só a trilha na Música', () => {
    open();
    const audio = TestBed.inject(SilentAudio);
    const mute = named('button', 'Mudo');
    const music = named('button', 'Música');
    const pressed = (): (string | null)[] =>
      [mute, music].map((button) => button.getAttribute('aria-pressed'));
    expect(pressed()).toEqual(['false', 'true']);
    music.click();
    fixture.detectChanges();
    expect([audio.muted(), audio.musicMuted(), ...pressed()]).toEqual([
      false,
      true,
      'false',
      'false',
    ]);
    music.click();
    mute.click();
    fixture.detectChanges();
    expect([audio.muted(), music.hasAttribute('disabled'), ...pressed()]).toEqual([
      true,
      true,
      'true',
      'false',
    ]);
  });

  it('mantém na pílula de som só Mudo e Música, sem botão de play/pause', () => {
    open();
    expect(root.querySelector('section.audio')?.getAttribute('aria-label')).toBe('Som');
    expect(root.querySelector('[data-testid="pause-motion"]')).toBeNull();
    expect(root.querySelectorAll('section.audio button')).toHaveLength(2);
  });

  it('o Tab segue a ordem da tela: som, seções e Mochila; fora da inicial, o som vem no fim', () => {
    const stops = (): string[] =>
      Array.from(root.querySelectorAll('a, button'), (stop) =>
        (stop.querySelector('.sr-only') ?? stop).textContent.trim(),
      );
    open();
    expect(stops()).toEqual(['Mudo', 'Música', 'História', 'Mural', 'Lojinha', 'Mochila, vazia']);
    fixture.componentRef.setInput('place', 'page');
    fixture.detectChanges();
    expect(stops()).toEqual(['Voltar ao site', 'Mochila, vazia', 'Mudo', 'Música']);
    // Tudo dentro de um marco com nome: o leitor de tela acha pela lista de regiões.
    for (const stop of root.querySelectorAll('a, button')) {
      expect(stop.closest('nav[aria-label], section[aria-label]')).not.toBeNull();
    }
  });

  it('fora da inicial vira um caminho de volta para a última seção vista', () => {
    open();
    const stage = TestBed.inject(Stage);
    stage.section.set('lojinha');
    fixture.detectChanges();
    stage.section.set(null);
    fixture.componentRef.setInput('place', 'page');
    fixture.detectChanges();
    expect(root.querySelector('.dock')).toBeNull();
    expect(named('a', 'Voltar ao site').getAttribute('href')).toBe('/#lojinha');
    expect(root.querySelector('[data-testid="bag-pill"]')).not.toBeNull();
  });

  it('na Mochila não oferece um link para ela mesma', () => {
    open('bag');
    expect(named('a', 'Voltar ao site').getAttribute('href')).toBe('/');
    expect(root.querySelector('[data-testid="bag-pill"]')).toBeNull();
  });
});
