import { type Signal, type WritableSignal } from '@angular/core';
import {
  type FieldTree,
  form,
  hidden,
  MAX_LENGTH,
  metadata,
  required,
  type SchemaPath,
  validate,
} from '@angular/forms/signals';

import { type FieldError } from '../../core/api/api-error';
import { type OrderRequest, type PaymentMethod, type PaymentRequest } from '../../core/api/models';
import {
  cardBrand,
  cvvLengths,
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
  readonly accept_terms: boolean;
  readonly method: PaymentMethod;
  readonly card: CardModel;
}

export interface CheckoutRules {
  readonly nicknameMax: Signal<number>;
  readonly messageMax: Signal<number>;
  /** Resposta à pergunta do recado: só com "Sim" ele é pedido. */
  readonly wantsMessage: Signal<boolean>;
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
    // Campo escondido não é validado nem segura erro do servidor: um dado do cartão que ele não
    // aceitou não pode impedir o pagamento com Pix.
    hidden(path.nickname, { when: () => !rules.wantsMessage() });
    hidden(path.message, { when: () => !rules.wantsMessage() });
    hidden(path.card, { when: ({ valueOf }) => valueOf(path.method) !== 'credit_card' });

    // Sem apelido, o mural mostra "Anônimo": em branco vale.
    metadata(path.nickname, MAX_LENGTH, () => rules.nicknameMax());
    validate(path.nickname, ({ value }) => lengthProblem(value(), rules.nicknameMax()));
    requiredText(path.message, rules.messageMax, 'Escreva o seu recado ou escolha a opção Não.');
    metadata(path.message, MAX_LENGTH, () => rules.messageMax());

    requiredText(path.full_name, () => 100, 'Informe o nome completo do pagador.');
    required(path.cpf, { message: 'Informe o CPF do pagador.' });
    validate(path.cpf, ({ value }) =>
      check(value() === '' || isValidCpf(value()), 'CPF inválido. Confira os 11 dígitos.'),
    );
    required(path.email, { message: 'Informe o e-mail que vai receber o recibo.' });
    validate(path.email, ({ value }) =>
      check(
        value() === '' || EMAIL.test(value().trim()),
        'E-mail inválido. Use o formato nome@exemplo.com.',
      ),
    );
    required(path.accept_terms, {
      message: 'Para continuar, aceite os Termos de Uso e a Política de Privacidade.',
    });

    const { card } = path;
    required(card.number, { message: 'Informe o número do cartão.' });
    validate(card.number, ({ value }) =>
      check(
        value() === '' || isValidCardNumber(value()),
        'Número do cartão inválido. Confira os dígitos.',
      ),
    );
    requiredText(card.holder_name, () => 100, 'Informe o nome impresso no cartão.');
    required(card.expiry, { message: 'Informe a validade do cartão.' });
    validate(card.expiry, ({ value }) => expiryProblem(value()));
    required(card.cvv, { message: 'Informe o código de segurança do cartão.' });
    validate(card.cvv, ({ value, valueOf }) =>
      cvvProblem(value(), cvvLengths(cardBrand(valueOf(card.number)))),
    );
    required(card.postal_code, { message: 'Informe o CEP do endereço da fatura.' });
    validate(card.postal_code, ({ value }) =>
      check(value() === '' || digitsOf(value()).length === 8, 'CEP inválido. São 8 dígitos.'),
    );
    requiredText(card.address_number, () => 10, 'Informe o número do endereço da fatura.');
    required(card.phone, { message: 'Informe um telefone com DDD.' });
    validate(card.phone, ({ value }) =>
      check(
        value() === '' || isValidPhone(value()),
        'Telefone inválido. Informe DDD e número, como (11) 99999-9999.',
      ),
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

/** Para o `required`, só espaços já é um valor. Aqui conta como vazio. */
function requiredText(path: SchemaPath<string>, max: () => number, message: string): void {
  required(path, { message });
  validate(
    path,
    ({ value }) =>
      check(value() === '' || value().trim() !== '', message) ?? lengthProblem(value(), max()),
  );
}

/** Conta caracteres como o backend (code points). */
function lengthProblem(value: string, max: number): Problem | undefined {
  return check(Array.from(value.trim()).length <= max, `Use no máximo ${max} caracteres.`);
}

function expiryProblem(value: string): Problem | undefined {
  if (value === '') {
    return undefined;
  }
  const expiry = parseExpiry(value);
  return (
    check(expiry !== null, 'Validade inválida. Informe mês e ano, como 05/30.') ??
    check(expiry !== null && !isExpired(expiry, new Date()), 'Este cartão está vencido.')
  );
}

function cvvProblem(value: string, lengths: readonly number[]): Problem | undefined {
  return check(
    value === '' || lengths.includes(value.length),
    `Código de segurança inválido. São ${lengths.join(' ou ')} dígitos.`,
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

/** Liga `errors[].field` do contrato ao campo da tela. O que não tem campo fica de fora. */
export function mapServerErrors(
  fields: FieldTree<CheckoutModel>,
  errors: readonly FieldError[],
): readonly ServerProblem[] {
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
  return errors.flatMap(({ field, message }) => {
    const fieldTree = targets[field];
    return fieldTree ? [{ kind: 'server', message, fieldTree }] : [];
  });
}
