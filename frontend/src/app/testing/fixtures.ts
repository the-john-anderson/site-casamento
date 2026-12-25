import { type MessageFields } from '../core/state/order-draft.store';

/** Respostas JSON válidas segundo docs/API_CONTRACT.md, para os testes. */
export const ORDER_ID = '0198a5b2-1111-7000-8000-000000000001';
export const MURAL_ID = '0198a5b2-2222-7000-8000-000000000002';

export const WITHOUT_MESSAGE: MessageFields = {
  immortal_tier: 'none',
  message: null,
  nickname: null,
};

export const catalogJson = {
  categories: [
    { id: 'sala', name: 'Sala & Entretenimento', tagline: 'Trailer garantido.' },
    { id: 'cozinha', name: 'Sobrevivência na Cozinha', tagline: 'Miojo gourmet.' },
    { id: 'faxina', name: 'Faxina & Sanidade Mental', tagline: 'Sem itens nesta fixture.' },
  ],
  items: [
    {
      id: 'sofa-soneca',
      category_id: 'sala',
      name: 'Sofá da Soneca Lendária',
      description: 'Só acorda com cheiro de pizza.',
      price: '3200.00',
      sprite: 'sofa-soneca',
      captions: [
        { min_percent: 1, text: 'Um botão do sofá.' },
        { min_percent: 100, text: 'Sofá inteiro!' },
      ],
      overkill_caption: 'O sofá ganhou um sofá.',
      upsell: false,
    },
    {
      id: 'kit-ifood',
      category_id: 'cozinha',
      name: 'Kit Emergência Queimei o Jantar',
      description: 'Chega em 50 minutos.',
      price: '40.00',
      sprite: 'kit-ifood',
      captions: [{ min_percent: 1, text: 'O sachê de ketchup.' }],
      overkill_caption: 'Pediu sobremesa.',
      upsell: true,
    },
  ],
  chips: [
    { id: 'basica', label: 'Cota Básica', percent: 10 },
    { id: 'povo', label: '⭐ Escolha do Povo', percent: 35 },
  ],
  default_percent: 35,
  immortal_tiers: [
    { id: 'common', name: 'Recado Comum', price: '1.00', description: 'No mural.' },
    { id: 'gold', name: 'Recado Imortal Dourado', price: '50.00', description: 'Dourado.' },
    { id: 'legendary', name: 'Modo Lendário', price: '100.00', description: 'Holográfico.' },
  ],
  limits: {
    message_max_length: 280,
    nickname_max_length: 40,
    max_lines: 20,
    max_order_total: '50000.00',
  },
  payment: {
    methods: ['pix', 'credit_card'],
    min_charge: '5.00',
    min_installment: '5.00',
    max_installments: 21,
    max_installments_other_brands: 12,
    sandbox: true,
  },
};

export const orderJson = {
  id: ORDER_ID,
  status: 'pending',
  total: '370.00',
  gifts_total: '320.00',
  immortal_total: '50.00',
  method: 'pix',
  installments: 1,
  lines: [{ item_id: 'sofa-soneca', name: 'Sofá', amount: '320.00', overkill: false }],
  immortal_tier: 'gold',
  pix: { qr_code_base64: 'iVBORw0KGgo=', copy_paste: '000201', expires_at: '2027-01-02T00:00:00Z' },
  created_at: '2027-01-01T00:00:00Z',
  paid_at: null,
};

export const muralEntryJson = {
  id: MURAL_ID,
  nickname: 'Tia do Pavê',
  message: 'Felicidades!',
  item_names: ['Sofá da Soneca Lendária'],
  tier: 'common',
  published_at: '2027-01-01T00:00:00Z',
};

export function problemJson(slug: string, status: number, extra: object = {}): object {
  return {
    type: `urn:pokemart:error:${slug}`,
    title: 'Erro',
    status,
    detail: `Detalhe de ${slug}.`,
    instance: '/api/teste',
    request_id: 'req-1',
    trace_id: 'trace-1',
    ...extra,
  };
}
