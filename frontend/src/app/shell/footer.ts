import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Icon } from '../shared';

@Component({
  selector: 'app-footer',
  imports: [Icon, RouterLink],
  template: `
    <footer data-testid="site-footer">
      <div class="page inner">
        <div class="meta">
          <p class="couple">
            <pm-icon name="heart" />
            <span>John &amp; Laila • 29 de Maio de 2027</span>
          </p>
          <p class="note">Presentes simbólicos de casamento.</p>
        </div>
        <nav class="legal" aria-label="Informações legais">
          <a routerLink="/privacidade">Política de Privacidade</a>
          <a routerLink="/termos">Termos de Uso</a>
        </nav>
      </div>
    </footer>
  `,
  styleUrl: './footer.css',
})
export class Footer {}
