import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Button, PixelFrame } from '../../shared';
import { Couple } from '../../shared/ui/couple';

@Component({
  selector: 'app-not-found',
  imports: [Button, Couple, PixelFrame, RouterLink],
  template: `
    <section class="page" aria-labelledby="not-found-title">
      <p class="sign" aria-hidden="true">404</p>
      <pm-couple pose="front" />
      <h1 id="not-found-title" class="text-headline">Esta rota não está no mapa</h1>
      <pm-pixel-frame tone="paper">
        <p>
          Você virou na esquina errada e saiu da cidade. A festa, o mural e a lojinha ficam para o
          outro lado.
        </p>
      </pm-pixel-frame>
      <div class="ways">
        <a pmButton routerLink="/">Voltar para o início</a>
        <a pmButton variant="outlined" routerLink="/" fragment="lojinha">Ir para a lojinha</a>
      </div>
    </section>
  `,
  styles: `
    section {
      display: grid;
      justify-items: center;
      gap: 1.5rem;
      padding-block: 3rem 4rem;
      text-align: center;
    }
    /* Placa de madeira de beira de estrada, com o poste atrás dos noivos. */
    .sign {
      position: relative;
      padding: 0.25rem 1.5rem 0.375rem;
      border: 4px solid var(--pm-ink);
      background: linear-gradient(#8a5a2b 0 6px, #6b431f 6px);
      color: var(--md-inverse-surface);
      font-family: var(--font-display);
      font-size: 3rem;
      font-weight: 600;
      line-height: 1;
      letter-spacing: 0.08em;
    }
    .sign::after {
      position: absolute;
      top: 100%;
      left: calc(50% - 0.625rem);
      width: 1.25rem;
      height: 5rem;
      border: 4px solid var(--pm-ink);
      border-top: 0;
      background: #8a5a2b;
      content: '';
    }
    pm-couple {
      position: relative;
      width: 192px;
    }
    pm-pixel-frame {
      max-width: 34rem;
    }
    .ways {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.75rem;
    }
  `,
})
export class NotFound {}
