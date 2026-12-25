import { type LegalRow } from './legal-table';

const CONTRACT = 'Execução de contrato ou de procedimentos a seu pedido (art. 7º, V)';

/** O que o site trata, com que finalidade, com que base legal (LGPD) e onde fica. */
export const DATA_ROWS: readonly LegalRow[] = [
  {
    title: 'Nome completo e e-mail de quem paga',
    cells: [
      [
        'Identificar quem deu o presente, emitir a cobrança, enviar o recibo, avisar os noivos e tratar de estorno.',
        `${CONTRACT} e obrigação legal ou regulatória ligada ao pagamento (art. 7º, II).`,
      ],
      ['Banco de dados do site, Asaas e Resend. Nunca no mural.'],
    ],
  },
  {
    title: 'CPF de quem paga',
    cells: [
      [
        'Emitir a cobrança: o Asaas exige o CPF do pagador.',
        `${CONTRACT} e obrigação legal ou regulatória ligada ao pagamento (art. 7º, II).`,
      ],
      ['Só no Asaas. Passa pela memória do nosso servidor e não é gravado.'],
    ],
  },
  {
    title: 'Dados do cartão',
    note: 'Número, nome impresso, validade, código de segurança, CEP, número do endereço e telefone',
    cells: [
      [
        'Autorizar o pagamento com cartão e prevenir fraude.',
        `${CONTRACT} e legítimo interesse na prevenção a fraude (art. 7º, IX).`,
      ],
      [
        'Só no Asaas, e só se você pagar com cartão. Passam pela memória do nosso servidor e não são gravados.',
      ],
    ],
  },
  {
    title: 'Pedido',
    note: 'Presentes, valores, forma de pagamento, parcelas, datas, código Pix e código da cobrança',
    cells: [
      [
        'Mostrar a situação do pagamento, conferir valores e impedir cobrança repetida.',
        `${CONTRACT}.`,
      ],
      [
        'Banco de dados do site e Asaas. O site guarda também uma assinatura do envio, que reconhece um pedido repetido e não permite ler os dados.',
      ],
    ],
  },
  {
    title: 'Aceite dos Termos e desta Política',
    note: 'Versão, data e hora',
    cells: [
      [
        'Comprovar que os documentos foram apresentados e aceitos.',
        'Exercício regular de direitos (art. 7º, VI).',
      ],
      ['Banco de dados do site.'],
    ],
  },
  {
    title: 'Apelido e recado',
    note: 'Só se você quiser deixar um recado',
    cells: [
      [
        'Publicar no mural depois do pagamento e mostrar aos noivos.',
        'Seu consentimento (art. 7º, I), que você pode retirar a qualquer momento.',
      ],
      ['Banco de dados do site, mural público e aviso por e-mail aos noivos.'],
    ],
  },
  {
    title: 'Endereço IP',
    cells: [
      [
        'Conter ataques e excesso de pedidos e, no cartão, permitir a análise de fraude.',
        'Legítimo interesse na segurança e na prevenção a fraude (art. 7º, IX). Se uma ordem judicial mandar guardar registros (Marco Civil da Internet, art. 15, § 1º), obrigação legal (art. 7º, II).',
      ],
      [
        'Memória do nosso servidor, por alguns minutos, Cloudflare e, nos pagamentos com cartão, Asaas. Não é gravado no banco de dados do site.',
      ],
    ],
  },
];

export const SERVICE_ROWS: readonly LegalRow[] = [
  {
    title: 'Asaas',
    note: 'Pagamento por Pix e cartão',
    cells: [
      [
        'Recebe nome, CPF, e-mail, valor e código do pedido.',
        'No cartão, recebe também os dados do cartão, o CEP, o número do endereço, o telefone e o endereço IP.',
      ],
      [
        'Instituição de pagamento brasileira. Guarda os registros da operação por pelo menos dez anos, como manda o Banco Central (Circular nº 3.978/2020, art. 67).',
        'Nas obrigações que são dele, o Asaas também é controlador dos dados.',
      ],
    ],
  },
  {
    title: 'Resend',
    note: 'Envio de e-mails',
    cells: [
      [
        'Envia o recibo para você, com nome, presentes, valores e forma de pagamento.',
        'Envia o aviso aos noivos, com o seu nome, apelido, presentes, valores e recado.',
        'Não recebe CPF nem dados do cartão.',
      ],
      [
        'Estados Unidos. Segundo o Resend, as mensagens e os registros de envio ficam lá por 30 dias.',
      ],
    ],
  },
  {
    title: 'Cloudflare',
    note: 'Entrega e proteção do site',
    cells: [
      [
        'Entrega as páginas, barra ataques e controla a entrada no painel dos noivos.',
        'Conhece o seu endereço IP. Tudo o que você envia ao site passa por ela, inclusive no pagamento.',
      ],
      [
        'Rede em vários países, com registros técnicos nos Estados Unidos e na União Europeia. Os dados do pagamento passam por ela sem ficar guardados.',
      ],
    ],
  },
  {
    title: 'Microsoft Azure',
    note: 'Hospedagem',
    cells: [
      ['Hospeda o servidor, o banco de dados e as cópias de segurança automáticas.'],
      ['Brasil (São Paulo), até o site ser desligado.'],
    ],
  },
];

const LOCAL = 'Armazenamento local (localStorage)';

/** Chave nova no navegador entra aqui: o build falha se faltar (scripts/finalize-build.mjs). */
export const BROWSER_ROWS: readonly LegalRow[] = [
  {
    title: 'order_token',
    note: 'Cookie',
    cells: [
      [
        'Permite que só este navegador acompanhe o pedido e veja o código Pix. É um código aleatório, enviado apenas ao consultar esse pedido.',
      ],
      ['7 dias.'],
    ],
  },
  {
    title: 'pokemart.mochila',
    note: LOCAL,
    cells: [
      [
        'Guarda os presentes e os valores escolhidos. Não guarda nome, CPF, e-mail, cartão nem recado.',
      ],
      ['Até você pagar ou esvaziar a Mochila.'],
    ],
  },
  {
    title: 'pokemart.pedido',
    note: LOCAL,
    cells: [
      ['Guarda o código do pedido, para você voltar ao Pix depois de fechar a página.'],
      ['Até o site mostrar o resultado do pagamento.'],
    ],
  },
  {
    title: 'pokemart.tentativa',
    note: LOCAL,
    cells: [
      ['Guarda um código aleatório que impede cobrar o mesmo pedido duas vezes.'],
      ['Até o servidor confirmar o que aconteceu com o pedido.'],
    ],
  },
  {
    title: 'pokemart.audio.mudo',
    note: LOCAL,
    cells: [['Lembra se você desligou o som.'], ['Até você limpar os dados do navegador.']],
  },
  {
    title: 'pokemart.audio.sem-musica',
    note: LOCAL,
    cells: [['Lembra se você desligou só a música.'], ['Até você limpar os dados do navegador.']],
  },
  {
    title: 'pokemart.start',
    note: 'Armazenamento da aba (sessionStorage)',
    cells: [['Lembra que você já passou pela tela inicial.'], ['Até você fechar a aba.']],
  },
];
