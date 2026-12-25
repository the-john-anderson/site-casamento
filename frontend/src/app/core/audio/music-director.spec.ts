import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { type MockInstance } from 'vitest';

import { Stage } from '../stage/stage';
import { AudioService } from './audio-service';
import { MusicDirector, resolveScene } from './music-director';
import { SilentAudio } from './silent-audio';

@Component({ selector: 'app-dummy', template: '' })
class DummyPage {}

describe('resolveScene', () => {
  it('mapeia a página inicial conforme gate, seção e fase', () => {
    expect(resolveScene('/', { gateOpen: true, section: 'historia', phase: 1 })).toBe('title');
    expect(resolveScene('/lojinha', { gateOpen: true, section: null, phase: 1 })).toBe('title');
    expect(resolveScene('/mural', { gateOpen: true, section: null, phase: 1 })).toBe('title');

    expect(resolveScene('/', { gateOpen: false, section: 'historia', phase: 1 })).toBe('phase-1');
    expect(resolveScene('/', { gateOpen: false, section: 'historia', phase: 2 })).toBe('phase-2');
    expect(resolveScene('/', { gateOpen: false, section: 'historia', phase: 3 })).toBe('phase-3');
    expect(resolveScene('/', { gateOpen: false, section: 'mural', phase: 3 })).toBe('shop');
    expect(resolveScene('/', { gateOpen: false, section: 'lojinha', phase: 3 })).toBe('shop');

    expect(
      resolveScene('/lojinha?ref=zap#lojinha', { gateOpen: false, section: null, phase: 1 }),
    ).toBe('shop');
    expect(resolveScene('/mural/', { gateOpen: false, section: null, phase: 1 })).toBe('shop');
    expect(resolveScene('/#historia', { gateOpen: false, section: null, phase: 2 })).toBe(
      'phase-2',
    );
  });

  it.each(['/mochila', '/pedido/123', '/privacidade', '/termos', '/admin', '/rota-desconhecida'])(
    'coloca %s na cena calma de checkout',
    (url) => {
      expect(resolveScene(url, { gateOpen: false, section: 'lojinha', phase: 3 })).toBe('checkout');
      expect(resolveScene(url, { gateOpen: true, section: null, phase: 1 })).toBe('checkout');
    },
  );
});

describe('MusicDirector', () => {
  let router: Router;
  let stage: Stage;
  let setScene: MockInstance<AudioService['setScene']>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: DummyPage },
          { path: 'lojinha', component: DummyPage },
          { path: 'mural', component: DummyPage },
          { path: 'mochila', component: DummyPage },
          { path: 'pedido/:id', component: DummyPage },
          { path: 'privacidade', component: DummyPage },
          { path: 'termos', component: DummyPage },
          { path: 'admin', component: DummyPage },
          { path: '**', component: DummyPage },
        ]),
        { provide: AudioService, useExisting: SilentAudio },
      ],
    });
    router = TestBed.inject(Router);
    stage = TestBed.inject(Stage);
    setScene = vi.spyOn(TestBed.inject(AudioService), 'setScene');
    TestBed.inject(MusicDirector);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('acompanha Stage e Router e chama setScene só quando a cena muda', async () => {
    stage.gateOpen.set(true);
    await router.navigateByUrl('/');
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('title');

    stage.gateOpen.set(false);
    stage.section.set('historia');
    stage.phase.set(1);
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('phase-1');

    const countBeforeSame = setScene.mock.calls.length;
    stage.phase.set(1);
    TestBed.tick();
    expect(setScene.mock.calls.length).toBe(countBeforeSame);

    stage.phase.set(2);
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('phase-2');

    stage.phase.set(3);
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('phase-3');

    stage.section.set('mural');
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('shop');

    stage.section.set('historia');
    stage.phase.set(2);
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('phase-2');

    await router.navigateByUrl('/mochila');
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('checkout');

    await router.navigateByUrl('/privacidade');
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('checkout');

    await router.navigateByUrl('/lojinha');
    stage.section.set('lojinha');
    TestBed.tick();
    expect(setScene).toHaveBeenLastCalledWith('shop');
  });
});
