import { TestBed } from '@angular/core/testing';

import { type OrderRequest } from '../api/models';
import { cents } from '../money/money';
import { ATTEMPT_STORAGE_KEY, PaymentAttemptStore } from './payment-attempt.store';

const OTHER_KEY = '11111111-2222-4333-8444-555555555555';

function request(cpf: string): OrderRequest {
  return {
    immortal_tier: 'common',
    message: 'Felicidades!',
    nickname: 'Tia do Pavê',
    privacy_version: '2026-12-24',
    expected_total: cents(32_000),
    lines: [{ item_id: 'sofa-soneca', amount: cents(32_000) }],
    payer: { full_name: 'Fulana de Tal', cpf, email: 'fulana@example.com' },
    payment: { method: 'pix' },
  };
}

function stored(): string | null {
  return localStorage.getItem(ATTEMPT_STORAGE_KEY);
}

/** Outra aba, ou a mesma depois de recarregar: memória nova, localStorage igual. */
function openTab(): PaymentAttemptStore {
  return TestBed.runInInjectionContext(() => new PaymentAttemptStore());
}

describe('PaymentAttemptStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('grava só a chave aleatória, antes do envio', () => {
    const { key } = openTab().begin(request('52998224725'));
    expect(key).toMatch(/^[\da-f-]{36}$/);
    expect(stored()).toBe(JSON.stringify({ version: '1', key }));
    expect(localStorage).toHaveLength(1);
  });

  it('sem desfecho, a chave vale para qualquer corpo, inclusive depois de recarregar', () => {
    const tab = openTab();
    const first = tab.begin(request('1'));
    tab.unanswered(first);
    expect(tab.begin(request('2')).key).toBe(first.key);

    const reloaded = openTab();
    expect(reloaded.unresolved()).toBe(true);
    expect(reloaded.begin(request('3'))).toMatchObject({ key: first.key, fresh: false });
  });

  it('201 encerra; o mesmo corpo nesta aba ainda é o mesmo pedido, outro corpo não', () => {
    const tab = openTab();
    const first = tab.begin(request('1'));
    tab.accepted(first);
    expect(tab.unresolved()).toBe(false);
    expect(openTab().unresolved()).toBe(false);

    const again = tab.begin(request('1'));
    expect(again.key).toBe(first.key);
    tab.accepted(again);
    expect(tab.begin(request('2')).key).not.toBe(first.key);
  });

  it('pedido encerrado: o mesmo corpo vira um pedido novo', () => {
    const tab = openTab();
    const first = tab.begin(request('1'));
    tab.accepted(first);
    tab.forgetPlaced();
    expect(tab.begin(request('1')).key).not.toBe(first.key);
  });

  it('402 encerra e o mesmo corpo ganha chave nova', () => {
    const tab = openTab();
    const first = tab.begin(request('1'));
    tab.notCharged(first);
    expect(tab.unresolved()).toBe(false);
    expect(tab.begin(request('1')).key).not.toBe(first.key);
  });

  it('certeza de que a chave não cobrou encerra até um envio anterior sem resposta', () => {
    const tab = openTab();
    const lost = tab.begin(request('1'));
    tab.unanswered(lost);
    tab.notCharged(tab.begin(request('1')));
    expect(tab.unresolved()).toBe(false);
    expect(openTab().unresolved()).toBe(false);
    expect(tab.begin(request('2')).key).not.toBe(lost.key);
  });

  it('4xx antes da cobrança só encerra se nenhum envio anterior ficou sem resposta', () => {
    const tab = openTab();
    tab.refused(tab.begin(request('1')));
    expect(tab.unresolved()).toBe(false);

    const lost = tab.begin(request('1'));
    tab.unanswered(lost);
    tab.refused(tab.begin(request('2')));
    expect(tab.unresolved()).toBe(true);
    expect(tab.begin(request('1')).key).toBe(lost.key);
  });

  it('encerrar um pedido antigo não esquece uma tentativa nova sem resposta', () => {
    const tab = openTab();
    tab.accepted(tab.begin(request('1')));
    const lost = tab.begin(request('2'));
    tab.unanswered(lost);
    tab.forgetPlaced();
    expect(tab.begin(request('2')).key).toBe(lost.key);
  });

  it('só a escolha explícita troca a chave de uma tentativa sem resposta', () => {
    const tab = openTab();
    const lost = tab.begin(request('1'));
    tab.unanswered(lost);
    tab.abandon(lost);
    expect(tab.unresolved()).toBe(false);
    expect(tab.begin(request('1')).key).not.toBe(lost.key);
  });

  it('duas abas dividem a chave em aberto', () => {
    const [first, second] = [openTab(), openTab()];
    const attempt = first.begin(request('1'));
    expect(second.begin(request('1')).key).toBe(attempt.key);
  });

  it('aba que ficou sem resposta segura a chave mesmo se a outra a encerrou', () => {
    const [first, second] = [openTab(), openTab()];
    const answered = first.begin(request('1'));
    const lost = second.begin(request('1'));
    first.accepted(answered);
    expect(stored()).toBe('');
    second.unanswered(lost);
    expect(openTab().begin(request('1')).key).toBe(lost.key);
  });

  it('não apaga a tentativa aberta por outra aba', () => {
    const tab = openTab();
    const attempt = tab.begin(request('1'));
    localStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify({ version: '1', key: OTHER_KEY }));
    tab.accepted(attempt);
    expect(tab.unresolved()).toBe(true);
    expect(tab.begin(request('2')).key).toBe(OTHER_KEY);
  });

  it('acompanha a outra aba pelo evento storage', () => {
    const tab = openTab();
    localStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify({ version: '1', key: OTHER_KEY }));
    window.dispatchEvent(new StorageEvent('storage', { key: ATTEMPT_STORAGE_KEY }));
    expect(tab.unresolved()).toBe(true);
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(tab.unresolved()).toBe(false);
  });

  it('com o localStorage bloqueado protege pela memória e avisa que é só nela', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Bloqueado', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Bloqueado', 'SecurityError');
    });
    const tab = openTab();
    const lost = tab.begin(request('1'));
    tab.unanswered(lost);
    expect(tab.onlyInMemory()).toBe(true);
    expect(tab.begin(request('2')).key).toBe(lost.key);
    tab.accepted(lost);
    expect([tab.unresolved(), tab.onlyInMemory()]).toEqual([false, false]);
  });

  it.each(['não é json', '{}', '{"version":"1","key":"../admin"}'])(
    'ignora conteúdo adulterado: %s',
    (text) => {
      localStorage.setItem(ATTEMPT_STORAGE_KEY, text);
      const tab = openTab();
      expect(tab.unresolved()).toBe(false);
      expect(tab.begin(request('1')).fresh).toBe(true);
    },
  );
});
