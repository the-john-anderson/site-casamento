import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { AudioService } from '../../core/audio/audio-service';
import { Button, CoupleNames, Icon } from '../../shared';
import { PressStartState } from './press-start-state';
import { TitleScene } from './title-scene';

@Component({
  selector: 'app-press-start',
  imports: [Button, CoupleNames, Icon, TitleScene],
  host: { '[attr.data-scroll-lock]': 'ready() && state.open() ? "" : null' },
  templateUrl: './press-start.html',
  styleUrl: './press-start.css',
})
export class PressStart {
  /** Página livre: o convidado apertou Start, ou já tinha apertado antes de recarregar. */
  readonly passed = output();

  protected readonly state = inject(PressStartState);
  /** Antes da hidratação um toque se perderia: até lá o botão aparece carregando. */
  protected readonly ready = signal(false);
  private readonly audio = inject(AudioService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly button = viewChild<unknown, ElementRef<HTMLElement>>('button', {
    read: ElementRef,
  });

  constructor() {
    const listeners = new AbortController();
    inject(DestroyRef).onDestroy(() => {
      listeners.abort();
      this.state.disarm();
    });
    afterNextRender(() => {
      if (!this.state.open()) {
        return;
      }
      if (!this.state.arm()) {
        this.passed.emit();
        return;
      }
      this.audio.preload();
      this.ready.set(true);
      this.document.addEventListener(
        'keydown',
        (event) => {
          this.onKeydown(event);
        },
        { signal: listeners.signal },
      );
      this.afterRender(() => {
        this.focusButton();
      });
    });
  }

  protected start(): void {
    if (!this.state.open()) {
      return;
    }
    // Dentro do gesto do convidado: fora dele o navegador não libera o som.
    this.audio.powerOn();
    // O botão vai sumir e levaria o foco junto.
    this.document.getElementById('conteudo')?.focus({ preventScroll: true });
    this.state.start();
    // Só depois do render a página deixa de ser inerte e aceita foco.
    this.afterRender(() => {
      this.passed.emit();
    });
  }

  private onKeydown(event: KeyboardEvent): void {
    if (!this.state.open() || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      this.focusButton();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      // A tecla ainda apertada desde a barra de endereço não vale como Start.
      if (!event.repeat) {
        this.start();
      }
    }
  }

  private focusButton(): void {
    this.button()?.nativeElement.focus({ preventScroll: true });
  }

  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}
