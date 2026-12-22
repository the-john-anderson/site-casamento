import { Component, computed, input, output } from '@angular/core';

import { type ApiError } from '../../core/api/api-error';
import { Button } from '../../shared';

/**
 * Erro do painel. Sem sessão, só uma navegação completa resolve: é ela que passa pelo login do
 * Cloudflare Access. Com a sessão vencida, o Access redireciona a chamada da API para outro domínio
 * e o navegador a bloqueia, então `network` também oferece o recarregamento.
 */
@Component({
  selector: 'app-admin-problem',
  imports: [Button],
  template: `
    <div class="problem" role="alert">
      @if (denied()) {
        <h2>Só entra quem é da casa</h2>
        <p>{{ error().message }}</p>
        <p>
          O painel é protegido pelo Cloudflare Access. Recarregue a página para abrir o login e
          entre com o e-mail autorizado. Se você já entrou, a sessão pode ter vencido.
        </p>
      } @else {
        <h2>O painel não respondeu</h2>
        <p>{{ error().message }}</p>
        @if (error().kind === 'network') {
          <p>Se a internet está boa, a sessão pode ter vencido: recarregue para entrar de novo.</p>
        }
        @if (error().requestId; as requestId) {
          <p class="request">Código para o suporte: {{ requestId }}</p>
        }
      }
      <div class="actions">
        @if (!denied()) {
          <button pmButton type="button" (click)="retry.emit()">Tentar de novo</button>
        }
        @if (denied() || error().kind === 'network') {
          <a pmButton href="/admin" [variant]="denied() ? 'filled' : 'outlined'"
            >Recarregar e entrar</a
          >
        }
      </div>
    </div>
  `,
  styles: `
    .problem {
      display: grid;
      gap: 0.75rem;
      max-width: 40rem;
      padding: 1.5rem;
      border: 2px solid var(--md-outline-variant);
      border-radius: var(--shape-lg);
      background: var(--md-surface-container-low);
    }
    h2 {
      font-size: var(--text-title);
    }
    .request {
      color: var(--md-on-surface-variant);
      font-size: var(--text-caption);
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-top: 0.5rem;
    }
  `,
})
export class AdminProblem {
  readonly error = input.required<ApiError>();
  readonly retry = output();
  protected readonly denied = computed(() =>
    ['unauthorized', 'forbidden'].includes(this.error().kind),
  );
}
