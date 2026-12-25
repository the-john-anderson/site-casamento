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
import { OWN_SOUNDS } from '../../core/audio/own-sounds';

/** Slider, chips e campo livre do mesmo valor, com a legenda reagindo ao percentual. */
@Component({
  selector: 'app-amount-picker',
  imports: [BrlPipe, Chip, PixelBurst, Sprite, TextField],
  viewProviders: [OWN_SOUNDS],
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
  private readonly field = viewChild.required(TextField);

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

  /** O leitor de tela diz o rótulo e o erro do campo. */
  focusAmount(): void {
    this.field().focus();
  }

  protected slide(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      const percent = event.target.valueAsNumber;
      this.state().setPercent(percent);
      this.audio.playCoin(percent);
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

  private celebrateOverkill(): void {
    // Valores a 1 centavo do preço podem arredondar para 100%, mas já são Overkill.
    this.audio.playCoin(Math.max(101, this.state().percent() ?? 101));
    this.burst().fire(26, 170);
    this.motion.play(this.stage().nativeElement, {
      scale: [1.12, 1],
      rotate: [-3, 0],
      ease: springDefault(),
    });
  }
}
