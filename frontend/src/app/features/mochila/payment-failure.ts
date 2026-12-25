import { type ApiError, type ApiErrorKind } from '../../core/api/api-error';
import { type PaymentMethod } from '../../core/api/models';
import { type PaymentAttempt } from '../../core/state/payment-attempt.store';

export interface PaymentFailure {
  readonly title: string;
  readonly messages: readonly string[];
  readonly offerPix: boolean;
  readonly offerReload: boolean;
  /** 409: a tentativa que o convidado pode abandonar, sabendo que ela talvez tenha sido cobrada. */
  readonly conflict: PaymentAttempt | null;
}

/**
 * O servidor devolve estes antes de reservar a chave: este envio não cobrou nada. `rate-limited`
 * fica de fora porque também sai depois da reserva: nele, e no 503, só vale `not_charged`.
 */
export const REFUSED_BEFORE_CHARGE: ReadonlyMap<ApiErrorKind, string> = new Map<
  ApiErrorKind,
  string
>([
  ['validation', 'Alguns dados não foram aceitos. Revise o preenchimento e tente novamente.'],
  [
    'unknown-item',
    'Um dos presentes não está mais disponível. Recarregue a página para atualizar a Mochila.',
  ],
  [
    'message-rejected',
    'O recado para o mural não foi aceito. Revise o texto, acima do pagamento, ou escolha a opção Não.',
  ],
  [
    'immortal-needs-message',
    'Falta escrever o recado para o mural, acima do pagamento. Se preferir, escolha a opção Não.',
  ],
  [
    'privacy-outdated',
    'Os documentos mudaram depois que você abriu esta página. Recarregue para ler e aceitar a versão atual. Os presentes continuam na Mochila, mas o recado e os dados de pagamento precisam ser preenchidos novamente.',
  ],
  [
    'total-changed',
    'O valor deste pedido mudou depois que você abriu esta página. Recarregue para conferir o novo total. Os presentes continuam na Mochila, mas o recado e os dados de pagamento precisam ser preenchidos novamente.',
  ],
  ['below-floor', 'O valor total está abaixo do mínimo aceito para pagamento.'],
  ['above-limit', 'O valor total está acima do máximo aceito por pedido.'],
  [
    'installments-invalid',
    'O número de parcelas escolhido não está disponível para este pagamento. Selecione um número menor e tente novamente.',
  ],
  [
    'idempotency-key-missing',
    'O pedido foi enviado de forma incompleta. Recarregue a página e tente novamente.',
  ],
  ['payload-too-large', 'O pedido passou do tamanho aceito. Reduza a lista de presentes.'],
]);

/** A página foi aberta antes de uma mudança no servidor: só recarregando ela volta a valer. */
const STALE_PAGE: ReadonlyMap<ApiErrorKind, string> = new Map<ApiErrorKind, string>([
  ['privacy-outdated', 'Os Termos de Uso e a Política de Privacidade foram atualizados'],
  ['total-changed', 'O valor do pedido foi atualizado'],
]);

const NOT_CHARGED = 'Nada foi cobrado, e os presentes continuam na sua Mochila.';
const UNKNOWN_CHARGE = 'Não foi possível confirmar se este envio foi cobrado.';
const SAFE_RETRY =
  'Você pode enviar de novo sem alterar os dados: se o pedido já tiver sido registrado, ele será reconhecido, e o sistema não cobra duas vezes.';
const PLAIN = { offerPix: false, offerReload: false, conflict: null };

export const ORDER_PAGE_FAILED: PaymentFailure = {
  ...PLAIN,
  title: 'Seu pedido já foi registrado',
  messages: [
    'A página de acompanhamento não pôde ser carregada. Não pague novamente: confira sua conexão e selecione "Voltar ao pedido", no topo desta página.',
  ],
};

/**
 * O que dizer quando o envio não deu certo. O texto é sempre daqui, pelo tipo do erro: o `detail`
 * do servidor serve o site inteiro e pode ter o humor da lojinha, que não entra no pagamento.
 */
export function toFailure(
  error: ApiError,
  attempt: PaymentAttempt,
  method: PaymentMethod,
): PaymentFailure {
  const isCard = method === 'credit_card';
  const orPix = isCard ? ', ou pague com Pix' : '';
  if (error.kind === 'payment-declined') {
    return {
      ...PLAIN,
      title: isCard ? 'Pagamento não autorizado' : 'Não foi possível gerar o Pix',
      messages: [
        NOT_CHARGED,
        isCard
          ? 'Confira os dados do cartão e do pagador, use outro cartão ou pague com Pix. Por segurança, os dados do cartão foram apagados desta página.'
          : 'Confira o nome completo, o CPF e o e-mail do pagador e tente novamente.',
      ],
      offerPix: isCard,
    };
  }
  if (error.kind === 'idempotency-conflict') {
    return {
      ...PLAIN,
      title: 'Uma tentativa anterior pode ter sido cobrada',
      messages: [
        'Ela tinha outros dados, e este navegador não recebeu a confirmação. Por segurança, nada novo foi cobrado agora.',
        'Confira o aplicativo do seu banco e o seu e-mail antes de pagar novamente.',
        'Para retomar o pedido anterior sem nova cobrança, informe os mesmos dados, presentes e forma de pagamento.',
      ],
      conflict: attempt,
    };
  }
  if (error.kind === 'rate-limited') {
    const wait = `Aguarde ${waitText(error.retryAfterSeconds)}`;
    return {
      ...PLAIN,
      title: 'Muitas tentativas em pouco tempo',
      messages: error.notCharged
        ? [NOT_CHARGED, `${wait} e tente novamente${orPix}.`]
        : [UNKNOWN_CHARGE, `${wait} antes de tentar novamente.`, SAFE_RETRY],
      offerPix: isCard && error.notCharged,
    };
  }
  // Antes do `not_charged` genérico: a recusa por documento antigo também vem com ele.
  const refusal = REFUSED_BEFORE_CHARGE.get(error.kind);
  if (refusal !== undefined) {
    return {
      ...PLAIN,
      title: STALE_PAGE.get(error.kind) ?? 'Não foi possível concluir o pedido',
      messages: [refusal, 'Este envio não foi cobrado.'],
      offerReload: STALE_PAGE.has(error.kind) || error.kind === 'unknown-item',
    };
  }
  if (error.notCharged) {
    return {
      ...PLAIN,
      title: 'O pagamento não foi concluído',
      messages: [
        NOT_CHARGED,
        `O processamento está temporariamente indisponível. Tente novamente em alguns minutos${orPix}.`,
      ],
      offerPix: isCard,
    };
  }
  return {
    ...PLAIN,
    title: 'Não recebemos a confirmação do envio',
    messages: [
      UNKNOWN_CHARGE,
      'Confira sua conexão com a internet e permaneça nesta página.',
      SAFE_RETRY,
    ],
  };
}

function waitText(seconds: number | null): string {
  if (seconds === null) {
    return 'alguns instantes';
  }
  if (seconds < 60) {
    return seconds === 1 ? '1 segundo' : `${seconds} segundos`;
  }
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`;
}
