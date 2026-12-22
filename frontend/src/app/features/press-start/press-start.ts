import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  Component,
  DestroyRef,
  type ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';

import { AudioService } from '../../core/audio/audio-service';
import { Button, CoupleNames } from '../../shared';
import { PressStartState } from './press-start-state';
import { TitleScene } from './title-scene';

/** Teclas que contam como "qualquer tecla". As de função e os atalhos seguem com o navegador. */
const START_KEYS = new Set(['Enter', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']);

@Component({
  selector: 'app-press-start',
  imports: [Button, CoupleNames, TitleScene],
  // Um toque em qualquer ponto do overlay vale como Start; os botões borbulham até aqui.
  host: { '(click)': 'start()' },
  templateUrl: './press-start.html',
  styleUrl: './press-start.css',
})
export class PressStart {
  protected readonly state = inject(PressStartState);
  private readonly audio = inject(AudioService);
  private readonly document = inject(DOCUMENT);
  private readonly overlay = viewChild<ElementRef<HTMLElement>>('overlay');

  constructor() {
    const keyboard = new AbortController();
    inject(DestroyRef).onDestroy(() => {
      keyboard.abort();
    });
    // A barra superior continua clicável por cima: navegar por ela também fecha a tela de título.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.state.dismiss();
      });

    afterNextRender(() => {
      if (this.state.arm()) {
        // Recarregou no meio da visita: a trilha volta no primeiro gesto.
        this.audio.startBgm();
      }
      if (this.state.open()) {
        this.overlay()?.nativeElement.focus({ preventScroll: true });
        this.document.addEventListener(
          'keydown',
          (event) => {
            this.onKeydown(event);
          },
          { signal: keyboard.signal },
        );
      }
    });
  }

  protected start(): void {
    if (this.state.open()) {
      this.audio.unlock();
      this.audio.startBgm();
      this.audio.playCoin(100);
      this.close();
    }
  }

  protected startMuted(): void {
    if (!this.audio.muted()) {
      this.audio.toggleMute();
    }
    this.start();
  }

  private close(): void {
    this.state.start();
    // O foco estava num elemento que vai sumir: segue para o conteúdo.
    this.document.getElementById('conteudo')?.focus({ preventScroll: true });
  }

  private onKeydown(event: KeyboardEvent): void {
    if (!this.state.open() || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (event.key === 'Tab') {
      this.trapTab(event);
      return;
    }
    if (event.key === 'Escape') {
      this.close();
      return;
    }
    const focused = this.document.activeElement;
    const isInteractive = focused?.matches('button, a') ?? false;
    const isAnyKey = START_KEYS.has(event.key) || event.key.length === 1;
    if (isAnyKey && !isInteractive && !event.repeat) {
      event.preventDefault();
      this.start();
    }
  }

  /** O Tab gira entre os botões do overlay, mesmo se o foco estiver na barra superior. */
  private trapTab(event: KeyboardEvent): void {
    const buttons = [
      ...(this.overlay()?.nativeElement.querySelectorAll<HTMLElement>('button') ?? []),
    ];
    const current = buttons.findIndex((button) => button === this.document.activeElement);
    const step = event.shiftKey ? -1 : 1;
    const from = current === -1 && event.shiftKey ? 0 : current;
    event.preventDefault();
    buttons.at((from + step) % Math.max(buttons.length, 1))?.focus();
  }
}
