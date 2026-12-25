import { Component, computed, inject, input } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';

import { type MessageTierId } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { RETENTION_DEADLINE } from '../../core/legal/legal';
import { BrlPipe } from '../../core/money/brl.pipe';
import { ZERO } from '../../core/money/money';
import { CatalogStore } from '../../core/state/catalog.store';
import { OrderDraftStore } from '../../core/state/order-draft.store';
import { TextField } from '../../shared';
import { TierPicker } from './tier-picker';

/**
 * Recado para o mural: a pergunta e, só com "Sim", o nível, o apelido e o texto. Fica fora do
 * `<form>` do pagamento, para o Enter do apelido não pagar o pedido.
 */
@Component({
  selector: 'app-message-step',
  imports: [BrlPipe, FormField, TextField, TierPicker],
  template: `
    <section aria-labelledby="mural-title">
      <h2 id="mural-title">Recado no mural</h2>
      <fieldset data-testid="wants-message">
        <legend>Deseja deixar um recado no mural dos noivos?</legend>
        <label class="answer">
          <input
            type="radio"
            name="wants-message"
            value="no"
            [checked]="!draft.wantsMessage()"
            (change)="answer(false)"
          />
          <span class="what">
            <strong>Não</strong>
            <small>O presente chega do mesmo jeito, só que sem discurso.</small>
          </span>
          <span class="price">+ {{ free | brl }}</span>
        </label>
        <label class="answer">
          <input
            type="radio"
            name="wants-message"
            value="yes"
            [checked]="draft.wantsMessage()"
            (change)="answer(true)"
          />
          <span class="what">
            <strong>Sim, quero deixar um recado</strong>
            <small>Zoeira, conselho ou declaração: você escreve, o mural aguenta.</small>
          </span>
          @if (cheapest(); as price) {
            <span class="price">a partir de + {{ price | brl }}</span>
          }
        </label>
      </fieldset>

      @if (draft.wantsMessage()) {
        <div class="fields" data-testid="message-fields">
          <app-tier-picker
            [nickname]="nickname()().value()"
            [message]="message()().value()"
            (picked)="playTier($event)"
          />
          <pm-text-field
            label="Seu nome ou apelido no mural (opcional)"
            hint="Em branco, o recado sai como Anônimo. O nome dos dados de pagamento nunca aparece no mural."
            autocomplete="nickname"
            data-testid="nickname"
            [formField]="nickname()"
          />
          <pm-text-field
            label="Seu recado"
            [hint]="messageHint"
            multiline
            [rows]="3"
            data-testid="message"
            [formField]="message()"
          />
        </div>
      }
    </section>
  `,
  styleUrl: './message-step.css',
})
export class MessageStep {
  readonly nickname = input.required<FieldTree<string>>();
  readonly message = input.required<FieldTree<string>>();

  protected readonly draft = inject(OrderDraftStore);
  private readonly catalog = inject(CatalogStore);
  private readonly audio = inject(AudioService);

  protected readonly free = ZERO;
  protected readonly messageHint = `Fica público no mural quando o pagamento for confirmado, até ${RETENTION_DEADLINE}. Você pode pedir a retirada antes. Só texto, sem links.`;
  protected readonly cheapest = computed(
    () =>
      this.catalog
        .catalog()
        ?.immortal_tiers.map((tier) => tier.price)
        .sort((a, b) => a - b)[0] ?? null,
  );

  protected answer(wants: boolean): void {
    this.draft.wantsMessage.set(wants);
    if (wants) {
      this.playTier(this.draft.selectedTier());
      // Um envio sem recado marcou tudo como tocado: os campos não nascem com erro.
      this.nickname()().reset();
      this.message()().reset();
    } else {
      this.audio.play('back');
    }
  }

  protected playTier(tier: MessageTierId): void {
    this.audio.play(tier === 'common' ? 'message-common' : 'message-immortal');
  }
}
