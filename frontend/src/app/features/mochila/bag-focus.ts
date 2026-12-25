import { afterNextRender, DOCUMENT, inject, Injector, Service } from '@angular/core';

export const BAG_TITLE_ID = 'mochila-title';
export const LINES_TITLE_ID = 'presentes-title';

/**
 * Devolve o foco quando o botão clicado some junto com o que mudou na Mochila: vai para o título da
 * lista ou, se ela esvaziou, para o da página.
 */
@Service()
export class BagFocus {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  toTitle(): void {
    afterNextRender(
      () => {
        const title =
          this.document.getElementById(LINES_TITLE_ID) ??
          this.document.getElementById(BAG_TITLE_ID);
        title?.focus();
      },
      { injector: this.injector },
    );
  }
}
