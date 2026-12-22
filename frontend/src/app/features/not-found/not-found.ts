import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Button, PixelFrame } from '../../shared';

@Component({
  selector: 'app-not-found',
  imports: [Button, PixelFrame, RouterLink],
  template: `
    <section class="page grid justify-items-start gap-6 py-16" aria-labelledby="not-found-title">
      <h1 id="not-found-title" class="text-headline">Esta rota não está no mapa</h1>
      <pm-pixel-frame tone="paper">
        <p>Você andou pelo mato alto e não encontrou nada. Nem um presente selvagem.</p>
      </pm-pixel-frame>
      <a pmButton routerLink="/">Voltar para o início</a>
    </section>
  `,
})
export class NotFound {}
