import { type Signal, type WritableSignal } from '@angular/core';
import {
  applyWhen,
  type FieldTree,
  form,
  MAX_LENGTH,
  metadata,
  required,
  validate,
} from '@angular/forms/signals';

import { type FieldError } from '../../core/api/api-error';
import { type OrderRequest, type PaymentMethod, type PaymentRequest } from '../../core/api/models';
import {
  digitsOf,
  isExpired,
  isValidCardNumber,
  isValidCpf,
  isValidPhone,
  parseExpiry,
} from './br-documents';

export interface CardModel {
  readonly holder_name: string;
  readonly number: string;
  readonly expiry: string;
  readonly cvv: string;
  readonly postal_code: string;
  readonly address_number: string;
  readonly phone: string;
}

/** Só vive no componente do checkout: nunca vai para store, storage ou log. */
export interface CheckoutModel {
  readonly nickname: string;
  readonly message: string;
  readonly full_name: string;
  readonly cpf: string;
  readonly email: string;
  readonly method: PaymentMethod;
  readonly card: CardModel;
}

export interface CheckoutRules {
  readonly nicknameMax: Signal<number>;
  readonly messageMax: Signal<number>;
  /** Tier pago escolhido: aí o recado deixa de ser opcional. */
  readonly wantsImmortal: Signal<boolean>;
  /** Motivo ligado ao total (piso, teto) que impede cobrar, ou `null`. */
  readonly totalProblem: Signal<string | null>;
}

export const EMPTY_CARD: CardModel = {
  holder_name: '',
  number: '',
  expiry: '',
  cvv: '',
  postal_code: '',
  address_number: '',
  phone: '',
};

// Mesma forma aceita pelo backend.
const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export function checkoutForm(
  model: WritableSignal<CheckoutModel>,
  rules: CheckoutRules,
): FieldTree<CheckoutModel> {
  return form(model, (path) => {
    required(path.nickname, { message: 'Diga como você quer aparecer no mural.' });
    metadata(path.nickname, MAX_LENGTH, () => rules.nicknameMax());
    validate(path.nickname, ({ value }) => textProblem(value(), rules.nicknameMax()));

    required(path.message, {
      message: 'Para imortalizar um recado, primeiro escreva o recado.',
      when: () => rules.wantsImmortal(),
    });
    metadata(path.message, MAX_LENGTH, () => rules.messageMax());
    validate(path.message, ({ value }) => textProblem(value(), rules.messageMax()));

    required(path.full_name, { message: 'Preencha o nome completo de quem vai pagar.' });
    validate(path.full_name, ({ value }) => textProblem(value(), 100));
    required(path.cpf, { message: 'Preencha o CPF de quem vai pagar.' });
    validate(path.cpf, ({ value }) =>
      check(value() === '' || isValidCpf(value()), 'CPF inválido. Confira os 11 números.'),
    );
    required(path.email, { message: 'Preencha um e-mail para receber o recibo.' });
    validate(path.email, ({ value }) =>
      check(
        value() === '' || EMAIL.test(value().trim()),
        'E-mail inválido. O formato é nome@exemplo.com.',
      ),
    );

    applyWhen(
      path.card,
      ({ valueOf }) => valueOf(path.method) === 'credit_card',
      (card) => {
        required(card.number, { message: 'Preencha o número do cartão.' });
        validate(card.number, ({ value }) =>
          check(
            value() === '' || isValidCardNumber(value()),
            'Número de cartão inválido. Confira os dígitos.',
          ),
        );
        required(card.holder_name, { message: 'Preencha o nome que está no cartão.' });
        validate(card.holder_name, ({ value }) => textProblem(value(), 100));
        required(card.expiry, { message: 'Preencha a validade do cartão.' });
        validate(card.expiry, ({ value }) => expiryProblem(value()));
        required(card.cvv, { message: 'Preencha o código de segurança.' });
        validate(card.cvv, ({ value }) =>
          check(value() === '' || /^\d{3,4}$/.test(value()), 'São 3 ou 4 números, no verso.'),
        );
        required(card.postal_code, { message: 'Preencha o CEP da fatura.' });
        validate(card.postal_code, ({ value }) =>
          check(value() === '' || digitsOf(value()).length === 8, 'O CEP tem 8 números.'),
        );
        required(card.address_number, { message: 'Preencha o número do endereço da fatura.' });
        validate(card.address_number, ({ value }) => textProblem(value(), 10));
        required(card.phone, { message: 'Preencha um telefone com DDD.' });
        validate(card.phone, ({ value }) =>
          check(
            value() === '' || isValidPhone(value()),
            'Telefone inválido. Use DDD e número, como (11) 99999-9999.',
          ),
        );
      },
    );

    validate(path, () => check(rules.totalProblem() === null, rules.totalProblem() ?? ''));
  });
}

interface Problem {
  readonly kind: string;
  readonly message: string;
}

function check(ok: boolean, message: string): Problem | undefined {
  return ok ? undefined : { kind: 'invalid', message };
}

/** Conta caracteres como o backend (code points). Vazio é assunto do `required`. */
function textProblem(value: string, max: number): Problem | undefined {
  if (value === '') {
    return undefined;
  }
  const text = value.trim();
  return (
    check(text !== '', 'Espaço em branco não conta. Escreva alguma coisa.') ??
    check(Array.from(text).length <= max, `Use no máximo ${max} caracteres.`)
  );
}

function expiryProblem(value: string): Problem | undefined {
  if (value === '') {
    return undefined;
  }
  const expiry = parseExpiry(value);
  return (
    check(expiry !== null, 'Use mês e ano, como 05/30.') ??
    check(expiry !== null && !isExpired(expiry, new Date()), 'Este cartão está vencido.')
  );
}

/** Corpo fiscal do pedido, sem máscaras. Chame só com o formulário válido. */
export function toPaymentFields(
  model: CheckoutModel,
  installments: number,
): Pick<OrderRequest, 'payer' | 'payment'> {
  return {
    payer: {
      full_name: model.full_name.trim(),
      cpf: digitsOf(model.cpf),
      email: model.email.trim(),
    },
    payment: toPayment(model, installments),
  };
}

function toPayment({ method, card }: CheckoutModel, installments: number): PaymentRequest {
  if (method === 'pix') {
    return { method };
  }
  const expiry = parseExpiry(card.expiry);
  return {
    method,
    installments,
    card: {
      holder_name: card.holder_name.trim(),
      number: digitsOf(card.number),
      expiry_month: expiry?.month ?? '',
      expiry_year: expiry?.year ?? '',
      cvv: card.cvv,
    },
    billing: {
      postal_code: digitsOf(card.postal_code),
      address_number: card.address_number.trim(),
      phone: digitsOf(card.phone),
    },
  };
}

export interface ServerProblem extends Problem {
  readonly fieldTree: FieldTree<unknown>;
}

/** Liga `errors[].field` do contrato ao campo da tela. O que não tem campo fica em `rest`. */
export function mapServerErrors(
  fields: FieldTree<CheckoutModel>,
  errors: readonly FieldError[],
): { readonly mapped: readonly ServerProblem[]; readonly rest: readonly string[] } {
  const targets: Readonly<Record<string, FieldTree<string>>> = {
    nickname: fields.nickname,
    message: fields.message,
    'payer.full_name': fields.full_name,
    'payer.cpf': fields.cpf,
    'payer.email': fields.email,
    'payment.card': fields.card.expiry,
    'payment.card.holder_name': fields.card.holder_name,
    'payment.card.number': fields.card.number,
    'payment.card.expiry_month': fields.card.expiry,
    'payment.card.expiry_year': fields.card.expiry,
    'payment.card.cvv': fields.card.cvv,
    'payment.billing.postal_code': fields.card.postal_code,
    'payment.billing.address_number': fields.card.address_number,
    'payment.billing.phone': fields.card.phone,
  };
  const mapped: ServerProblem[] = [];
  const rest: string[] = [];
  for (const { field, message } of errors) {
    const fieldTree = targets[field];
    if (fieldTree) {
      mapped.push({ kind: 'server', message, fieldTree });
    } else {
      rest.push(message);
    }
  }
  return { mapped, rest };
}
