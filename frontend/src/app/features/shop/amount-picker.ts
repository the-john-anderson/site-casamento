import {
  afterRenderEffect,
  Component,
  type ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { type CatalogItem, type PercentChip } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { BrlPipe } from '../../core/money/brl.pipe';
import {
  Chip,
  Motion,
  PixelBurst,
  springDefault,
  springFast,
  Sprite,
  TextField,
} from '../../shared';
import { type AmountState } from './amount-state';

/** Um arrasto dispara dezenas de eventos por segundo; moedinha demais vira ruído. */
const COIN_INTERVAL_MS = 45;

/** Slider, chips e campo livre do mesmo valor, com a legenda reagindo ao percentual. */
@Component({
  selector: 'app-amount-picker',
  imports: [BrlPipe, Chip, PixelBurst, Sprite, TextField],
  templateUrl: './amount-picker.html',
  styleUrl: './amount-picker.css',
  host: { '[class.overkill]': 'state().overkill()' },
})
export class AmountPicker {
  readonly item = input.required<CatalogItem>();
  readonly state = input.required<AmountState>();
  readonly chips = input.required<readonly PercentChip[]>();

  /** O slider já fala por aria-valuetext; isto cobre o campo e os chips. */
  protected readonly announcement = signal('');

  private readonly audio = inject(AudioService);
  private readonly motion = inject(Motion);
  private readonly caption = viewChild.required<ElementRef<HTMLElement>>('caption');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly burst = viewChild.required(PixelBurst);
  private lastCoinAt = 0;

  constructor() {
    let shownCaption: string | null = null;
    let wasOverkill: boolean | null = null;
    let owner: AmountState | null = null;
    afterRenderEffect(() => {
      const state = this.state();
      const text = state.caption();
      const overkill = state.overkill();
      if (owner === state) {
        if (overkill && wasOverkill === false) {
          untracked(() => {
            this.celebrateOverkill();
          });
        } else if (text !== shownCaption) {
          this.motion.play(this.caption().nativeElement, { scale: [0.94, 1], ease: springFast() });
        }
      }
      owner = state;
      shownCaption = text;
      wasOverkill = overkill;
    });
  }

  protected slide(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      const percent = event.target.valueAsNumber;
      this.state().setPercent(percent);
      this.playCoin(percent);
    }
  }

  protected choose(chip: PercentChip): void {
    this.state().setPercent(chip.percent);
    this.audio.playCoin(chip.percent);
    this.announce();
  }

  protected commitText(): void {
    this.state().commitText();
    this.announce();
  }

  private announce(): void {
    if (this.state().valid()) {
      this.announcement.set(this.state().description());
    }
  }

  private playCoin(percent: number): void {
    const now = performance.now();
    if (now - this.lastCoinAt >= COIN_INTERVAL_MS) {
      this.lastCoinAt = now;
      this.audio.playCoin(percent);
    }
  }

  private celebrateOverkill(): void {
    this.audio.playCoin(this.state().percent() ?? 100);
    this.burst().fire(26, 170);
    this.motion.play(this.stage().nativeElement, {
      scale: [1.12, 1],
      rotate: [-3, 0],
      ease: springDefault(),
    });
  }
}
