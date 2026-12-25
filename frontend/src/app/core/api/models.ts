/**
 * Modelos do contrato (docs/API_CONTRACT.md) já validados. Os nomes seguem o `snake_case` do JSON;
 * a única conversão é a de dinheiro, que vira `Cents`.
 */
import { type Cents, parseApiMoney } from '../money/money';
import {
  array,
  boolean,
  type Decoded,
  type Decoder,
  DecodeError,
  integer,
  matching,
  nullable,
  object,
  oneOf,
  string,
} from './decode';

const money: Decoder<Cents> = (value, path) => {
  const amount = parseApiMoney(string(value, path));
  if (amount === null) {
    throw new DecodeError(path, 'valor decimal com 2 casas');
  }
  return amount;
};
const isoDate: Decoder<string> = (value, path) => {
  const text = string(value, path);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(text) || Number.isNaN(Date.parse(text))) {
    throw new DecodeError(path, 'data ISO 8601');
  }
  return text;
};
const uuid = matching(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i, 'UUID');
const slug = matching(/^[a-z\d]+(?:-[a-z\d]+)*$/, 'slug');

export const ORDER_STATUSES = ['pending', 'paid', 'declined', 'expired', 'refunded'] as const;
export const PAYMENT_METHODS = ['pix', 'credit_card'] as const;
/** Os recados pagos do mural, do mais simples ao mais caro. */
export const MESSAGE_TIERS = ['common', 'gold', 'legendary'] as const;
/** Nível do recado de um pedido. `none` é o pedido sem recado: nada vai para o mural. */
export const IMMORTAL_TIERS = ['none', ...MESSAGE_TIERS] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type MessageTierId = (typeof MESSAGE_TIERS)[number];
export type ImmortalTierId = (typeof IMMORTAL_TIERS)[number];

export function isFinalStatus(status: OrderStatus): boolean {
  return status !== 'pending';
}

const category = object({ id: slug, name: string, tagline: string });
const caption = object({ min_percent: integer(1), text: string });
const catalogItem = object({
  id: slug,
  category_id: slug,
  name: string,
  description: string,
  price: money,
  /** Nome do desenho em shared/art/item-sprites.ts. */
  sprite: slug,
  captions: array(caption),
  overkill_caption: string,
  upsell: boolean,
});
const percentChip = object({ id: slug, label: string, percent: integer(1, 100) });
const immortalTier = object({
  id: oneOf(MESSAGE_TIERS),
  name: string,
  price: money,
  description: string,
});

export const catalogDecoder = object({
  categories: array(category),
  items: array(catalogItem),
  chips: array(percentChip),
  default_percent: integer(1, 100),
  immortal_tiers: array(immortalTier),
  limits: object({
    message_max_length: integer(1),
    nickname_max_length: integer(1),
    max_lines: integer(1),
    max_order_total: money,
  }),
  payment: object({
    methods: array(oneOf(PAYMENT_METHODS)),
    min_charge: money,
    min_installment: money,
    max_installments: integer(1),
    /** Limite das bandeiras que não são Visa nem Mastercard. */
    max_installments_other_brands: integer(1),
    sandbox: boolean,
  }),
});

export const orderStatusDecoder = object({ status: oneOf(ORDER_STATUSES) });

export const orderViewDecoder = object({
  id: uuid,
  status: oneOf(ORDER_STATUSES),
  total: money,
  gifts_total: money,
  immortal_total: money,
  method: oneOf(PAYMENT_METHODS),
  installments: integer(1),
  lines: array(object({ item_id: slug, name: string, amount: money, overkill: boolean })),
  immortal_tier: oneOf(IMMORTAL_TIERS),
  pix: nullable(
    object({
      qr_code_base64: matching(/^[A-Za-z\d+/]+={0,2}$/, 'imagem em base64'),
      copy_paste: string,
      expires_at: isoDate,
    }),
  ),
  created_at: isoDate,
  paid_at: nullable(isoDate),
});

const muralFields = {
  id: uuid,
  nickname: string,
  message: string,
  item_names: array(string),
  tier: oneOf(MESSAGE_TIERS),
  published_at: isoDate,
};
export const muralPageDecoder = object({
  hall_of_fame: array(object(muralFields)),
  entries: array(object(muralFields)),
  next_before: nullable(uuid),
});

export const adminSummaryDecoder = object({
  paid_total: money,
  gifts_total: money,
  immortal_total: money,
  paid_orders: integer(),
  pending_orders: integer(),
  refunded_orders: integer(),
  items: array(object({ item_id: slug, name: string, total: money, contributions: integer() })),
});

export const adminOrderDecoder = object({
  id: uuid,
  status: oneOf(ORDER_STATUSES),
  /** Sem recado, ou com recado sem apelido. */
  nickname: nullable(string),
  /** Nome e e-mail somem quando os dados do pedido são anonimizados. */
  payer_name: nullable(string),
  payer_email: nullable(string),
  message: nullable(string),
  immortal_tier: oneOf(IMMORTAL_TIERS),
  total: money,
  method: oneOf(PAYMENT_METHODS),
  installments: integer(1),
  lines: array(
    object({
      item_id: slug,
      name: string,
      amount: money,
      percent: matching(/^\d+\.\d{2}$/, 'percentual com 2 casas'),
    }),
  ),
  created_at: isoDate,
  paid_at: nullable(isoDate),
  /** Aceite dos Termos e da Política. Nulo em pedidos anteriores a ele. */
  privacy_version: nullable(string),
  privacy_accepted_at: nullable(isoDate),
  anonymized_at: nullable(isoDate),
});
export const adminOrdersDecoder = object({
  orders: array(adminOrderDecoder),
  next_before: nullable(uuid),
});

export const adminMuralEntryDecoder = object({ ...muralFields, hidden: boolean, order_id: uuid });
export const adminMuralDecoder = object({
  entries: array(adminMuralEntryDecoder),
  next_before: nullable(uuid),
});

export type Catalog = Decoded<typeof catalogDecoder>;
export type Category = Decoded<typeof category>;
export type CatalogItem = Decoded<typeof catalogItem>;
export type ItemCaption = Decoded<typeof caption>;
export type PercentChip = Decoded<typeof percentChip>;
export type ImmortalTier = Decoded<typeof immortalTier>;
export type OrderView = Decoded<typeof orderViewDecoder>;
export type OrderLineView = OrderView['lines'][number];
export type PixCharge = NonNullable<OrderView['pix']>;
export type MuralPage = Decoded<typeof muralPageDecoder>;
export type MuralEntry = MuralPage['entries'][number];
export type AdminSummary = Decoded<typeof adminSummaryDecoder>;
export type AdminOrdersPage = Decoded<typeof adminOrdersDecoder>;
export type AdminOrder = Decoded<typeof adminOrderDecoder>;
export type AdminMuralPage = Decoded<typeof adminMuralDecoder>;
export type AdminMuralEntry = Decoded<typeof adminMuralEntryDecoder>;

export interface OrderLineRequest {
  readonly item_id: string;
  readonly amount: Cents;
}

/** Dados fiscais: só passam pelo formulário e pela requisição. Nunca guarde em store ou storage. */
export interface PayerRequest {
  readonly full_name: string;
  readonly cpf: string;
  readonly email: string;
}

export interface CreditCardRequest {
  readonly method: 'credit_card';
  readonly installments: number;
  readonly card: {
    readonly holder_name: string;
    readonly number: string;
    readonly expiry_month: string;
    readonly expiry_year: string;
    readonly cvv: string;
  };
  readonly billing: {
    readonly postal_code: string;
    readonly address_number: string;
    readonly phone: string;
  };
}

export type PaymentRequest = { readonly method: 'pix' } | CreditCardRequest;

export interface OrderRequest {
  readonly immortal_tier: ImmortalTierId;
  /** Obrigatório com recado e nulo quando o nível é `none`, assim como o apelido, que é sempre opcional. */
  readonly message: string | null;
  readonly nickname: string | null;
  /** Versão dos Termos e da Política que o convidado aceitou (core/legal/legal.ts). */
  readonly privacy_version: string;
  /** O total do botão de pagar: se o servidor chegar a outro valor, ele recusa em vez de cobrar. */
  readonly expected_total: Cents;
  readonly lines: readonly OrderLineRequest[];
  readonly payer: PayerRequest;
  readonly payment: PaymentRequest;
}
