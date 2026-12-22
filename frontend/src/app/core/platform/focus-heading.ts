/** Leva o foco ao título da seção, para o teclado e o leitor de tela seguirem dali. Não rola a página. */
export function focusHeading(section: HTMLElement): void {
  const target = section.querySelector<HTMLElement>('h2') ?? section;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
}
