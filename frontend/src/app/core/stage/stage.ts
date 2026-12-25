import { Service, signal } from '@angular/core';

/** Seções da página inicial, na ordem em que aparecem. O valor é o `id` do elemento e o fragmento. */
export const SECTIONS = ['historia', 'mural', 'lojinha'] as const;
export type Section = (typeof SECTIONS)[number];

export function isSection(value: unknown): value is Section {
  return SECTIONS.some((section) => section === value);
}

/** Fases da história: encontro, pedido e altar. */
export type Phase = 1 | 2 | 3;

/**
 * Onde o convidado está. Quem desenha a página escreve aqui e quem reage (pílulas, trilha sonora)
 * só lê. Muda apenas em marcos, nunca a cada pixel rolado.
 */
@Service()
export class Stage {
  /** A tela PRESS START está cobrindo a página. */
  readonly gateOpen = signal(false);
  /** Seção que domina a tela, ou `null` fora da página inicial. */
  readonly section = signal<Section | null>(null);
  readonly phase = signal<Phase>(1);
}
