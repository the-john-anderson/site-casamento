import { jokesIn } from './serious-text';

describe('jokesIn', () => {
  // Textos que já estiveram na área de pagamento ou ainda vêm do servidor.
  it.each([
    'O Pix fugiu!',
    'Conversando com o seu banco',
    'O QR Code ainda está sendo desenhado pixel por pixel.',
    'Falta só o Pix',
    'Seu pagamento caiu!',
    'Calma, treinador! Muitas tentativas seguidas.',
    'O caixa da lojinha está fora do ar.',
    'O cartão usou Esquiva Extrema',
    'Notinha da lojinha',
    'Acima de 12x, só com Visa ou Mastercard.',
    'Só Visa e Mastercard',
    'Visa e Mastercard apenas',
    'Trocamos 18x por 12x.',
    'Respeite a avó.',
    'Pagamento confirmado 🎉',
  ])('acusa "%s"', (text) => {
    expect(jokesIn(text)).not.toEqual([]);
  });

  it.each([
    'Nenhuma cobrança real é feita.',
    'Bandeira identificada: Visa',
    'Li e aceito os Termos de Uso e a Política de Privacidade.',
    'Em até 21x sem juros',
    'Exemplo: 05/30',
  ])('deixa passar "%s"', (text) => {
    expect(jokesIn(text)).toEqual([]);
  });
});
