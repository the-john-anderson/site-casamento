# Dados pessoais, cartão e imposto: como o site cumpre a lei

Para quem responde pelo site de presentes de John & Laila (festa em 29/05/2027). Diz o que o site faz com dados
pessoais, por quê, e o que vocês precisam fazer com as próprias mãos.

> **Isto não substitui advogado nem contador.** É um guia técnico, com as normas consultadas em dezembro de 2026.
> Leis, limites e contratos mudam. Os pontos marcados com **confirmar** pedem um profissional antes de o site receber
> dinheiro.

| Referência | Valor |
| --- | --- |
| Versão da Política e dos Termos | `2026-12-24` |
| Dados pessoais no site | até **25/11/2027**, 180 dias depois da festa |
| Pedido que não foi pago | apagado por inteiro em 30 dias; o código Pix, assim que o pedido é pago, recusado ou vence |
| Backups | 30 dias, no servidor e fora dele |
| Quem responde (controlador) | `LEGAL_CONTROLLER_NAME`, `LEGAL_CONTACT_EMAIL` e, se houver, `LEGAL_CONTROLLER_DOCUMENT` no `.env` |

Mudou o que o site coleta, para quem envia ou por quanto tempo guarda? No mesmo PR, mude `/privacidade`, este
documento e a versão (`frontend/src/app/core/legal/legal.ts` e `backend/app/domain/models.py`).

## 1. Normas que valem aqui

- **LGPD** (Lei 13.709/2018). A lei não alcança o uso feito por pessoa física para fins só particulares e não econômicos
  (art. 4º, I). Como o site recebe dinheiro e usa serviços de terceiros, tratamos a LGPD como aplicável.
- **Agente de pequeno porte** (Resolução CD/ANPD 2/2022). Pessoa física e MEI entram (art. 2º). O regime dá registro
  simplificado (art. 9º), dispensa o encarregado se houver um canal de atendimento (art. 11) e dobra alguns prazos
  (art. 14). Quem faz tratamento de alto risco fica de fora (art. 3º): são precisos um critério geral, como larga
  escala, e um específico, como dados de idosos (art. 4º). Uma lista de convidados não chega à larga escala.
  **Confirmar.**
- **Transferência internacional** (LGPD, art. 33, e Resolução CD/ANPD 19/2024): seção 5.
- **Incidentes** (Resolução CD/ANPD 15/2024): seção 7.
- **Marco Civil** (Lei 12.965/2014). A guarda de registros de acesso por 6 meses obriga pessoa jurídica que explora a
  aplicação de forma profissional e com fins econômicos (art. 15). O site é pessoal e não grava IP. Uma ordem judicial
  pode exigir a guarda por prazo certo (art. 15, § 1º). Se o site ficar em nome do MEI, **confirmar** esta leitura.
- **Banco Central** (Circular 3.978/2020, art. 67): obriga o Asaas a guardar os registros por pelo menos dez anos. O
  site não consegue encurtar esse prazo.

A ANPD é hoje a **Agência** Nacional de Proteção de Dados (Lei 15.352/2026).

## 2. Registro das operações (art. 37)

Registro simplificado, para apresentar à ANPD se ela pedir. Os titulares são os convidados, salvo quando dito.

| Operação | Dados | Finalidade | Base legal (LGPD) | Quem mais trata | Retenção | Medidas |
| --- | --- | --- | --- | --- | --- | --- |
| **Cobrança por Pix** | Nome, CPF, e-mail, presentes, valores, código Pix | Emitir e confirmar o pagamento | Art. 7º, V e II | Asaas; Cloudflare e Azure, no caminho | Site: até 25/11/2027, ou 30 dias se não foi pago. CPF: nunca gravado. Asaas: 10 anos ou mais | HTTPS; CPF só em memória; filtro nos logs |
| **Cobrança no cartão** | Os do Pix, mais número, nome impresso, validade, CVV, CEP, número do endereço, telefone e IP | Autorizar e prevenir fraude | Art. 7º, V, II e IX | Asaas; Cloudflare e Azure, no caminho | Cartão, endereço, telefone e IP: nunca gravados no site | Idem, mais o freio de cartões recusados. Ver seção 6 |
| **Recibo e aviso ao casal** | Nome, e-mail, presentes, valores; no aviso, também apelido e recado | Comprovar o pagamento e avisar os noivos | Art. 7º, V | Resend (EUA) | Fila no site: até 25/11/2027. Resend: 30 dias. Caixa do casal: apagar no mesmo prazo do site | Sem CPF nem cartão no e-mail |
| **Mural** | Apelido (opcional), recado, nome dos presentes, data | Publicar a homenagem | Art. 7º, I | Cloudflare e Azure; é público | Até o convidado pedir, ou 25/11/2027 | Padrão é "sem recado"; nunca mostra nome completo nem valor; `noindex` |
| **Acompanhar o pedido** | Cookie `order_token`, código do pedido no navegador | Só quem pagou vê o próprio pedido, e não há cobrança repetida | Art. 7º, V | Cloudflare e Azure, no caminho | Cookie: 7 dias. No banco, só o hash, até 25/11/2027 | `HttpOnly`, `Secure`, `SameSite=Strict` |
| **Aceite** | Versão, data e hora | Provar o que foi aceito | Art. 7º, VI | Azure | Fica com o pedido, sem o nome depois do expurgo | Gravado pelo servidor |
| **Segurança** | IP | Conter ataque e excesso de pedidos | Art. 7º, IX (seção 3) | Cloudflare | No servidor, minutos em memória | Logs do site sem IP nem navegador |
| **Painel** | E-mail dos noivos | Controlar quem entra | Art. 7º, VI | Cloudflare Access | Logs rotativos: 5 arquivos de 10 MB por serviço | Login na Cloudflare e lista de e-mails na API |
| **Backup** | Cópia do banco | Não perder os pedidos | Art. 7º, IX (seção 3) | Azure | 30 dias | Container sem rede; cópia externa criptografada |

O servidor, o banco e os backups automáticos ficam na Azure, em São Paulo.

## 3. Legítimo interesse: a avaliação (art. 10)

Usado só na segurança, na prevenção a fraude e no backup. Segue as fases do guia da ANPD de fevereiro de 2024.

| Fase | Segurança e fraude (IP) | Backup |
| --- | --- | --- |
| **Finalidade** | Barrar ataques e teste de cartões roubados, que prejudicam os convidados e o site | Recuperar pedidos pagos depois de uma falha |
| **Necessidade** | Sem IP não há como limitar abuso. Fica em memória, por até 10 minutos, e não vai para o banco nem para os logs | A cópia é do banco inteiro, mas o banco já não tem CPF nem cartão. 30 dias bastam para notar um erro |
| **Balanceamento** | Quem paga pela internet espera essa proteção. Não há perfil nem outro uso | Quem deu um presente espera que o registro não se perca. O risco é a cópia vazar |
| **Salvaguardas** | Aviso em `/privacidade`; revisão humana de quem for barrado por engano | Container sem rede, criptografia fora do servidor, exclusão em 30 dias, exclusões refeitas ao restaurar |

Conclusão: os dois usos cabem no legítimo interesse, enquanto essas salvaguardas existirem.

## 4. Quando um convidado pede algo (arts. 18 a 20)

Respondam **em até 15 dias**, sem cobrar nada, pelo canal de atendimento. É o prazo que `/privacidade` promete, mais
curto que o dobro que a Resolução 2/2022 permite a agente de pequeno porte. Antes, confirmem que a pessoa é a dona dos
dados: o pedido veio do e-mail do pagamento, ou ela sabe o código do pedido. Nunca peçam foto de documento.

| Pedido | O que fazer |
| --- | --- |
| **Confirmar, ver ou levar os dados** (I, II, V) | Rodar a consulta abaixo e mandar o resultado para o e-mail do pedido. CPF e cartão não estão no site: para eles, indicar o Asaas |
| **Corrigir** (III) | O painel não edita. Nome ou e-mail errado: corrigir no banco, como abaixo. Recado: ocultar no painel, porque um texto novo exigiria outro envio |
| **Apagar** (IV e VI) | Botão **Apagar dados pessoais**, no `/admin`, em Contribuições, detalhes do pedido. Depois, os passos da lista de exclusões |
| **Saber com quem foi compartilhado** (VII) | Seção 3 de `/privacidade`. Sobre transferência internacional, também em 15 dias |
| **Retirar o recado** (IX) | **Ocultar**, na aba Mural, tira do ar na hora. Se a pessoa retirou o consentimento, usar também **Apagar dados pessoais** |
| **Opor-se ou pedir revisão** (art. 18, § 2º, e art. 20) | Ler o caso e responder com o motivo |

Todos os pedidos de um e-mail, no servidor:

```bash
docker compose exec -T backup sqlite3 -json /data/pokemart.db "
  SELECT id, status, method, installments, (gifts_cents + immortal_cents) / 100.0 AS total, created_at, paid_at,
         payer_name, payer_email, nickname, message, privacy_version, privacy_accepted_at
  FROM orders WHERE lower(payer_email) = lower('CONVIDADO@EXEMPLO.COM')"
```

Corrigir um dado (apóstrofo no nome se escreve dobrado, como em `D''Ávila`):

```bash
docker compose exec -T backup sqlite3 /data/pokemart.db "
  UPDATE orders SET payer_name = 'NOME CERTO' WHERE id = 'CODIGO-DO-PEDIDO' AND anonymized_at IS NULL"
```

**O que o botão de apagar faz.** Saem nome, e-mail, apelido, recado, entrada no mural, código Pix, assinatura do
envio, credencial de acompanhamento e fila de e-mails. Ficam presentes, valores, datas, aceite e o código da cobrança.
Pelo código, quem tem a senha do Asaas ainda acha o pagador lá: por isso `/privacidade` diz isso em vez de prometer
anonimato completo. Pedido à espera de pagamento não pode ser apagado; esperem ele ser pago, recusado ou vencer.

### Lista de exclusões

Mantenham uma lista fora do site com três colunas: **código do pedido, data e o que foi feito** (sem nome nem e-mail).
A cada exclusão:

1. usem o botão e anotem na lista;
2. apaguem da caixa de e-mail o aviso daquele presente;
3. respondam ao convidado que os backups levam até 30 dias para sumir e que o Asaas guarda os registros dele por lei.

A lista serve para refazer as exclusões quando um backup for restaurado
([`DEPLOY.md`, seção 8](DEPLOY.md#restaurar)). Sem ela, os dados voltariam sem ninguém perceber.

## 5. Dados que saem do Brasil (art. 33)

| Serviço | Onde | O que se sabe |
| --- | --- | --- |
| **Resend** | Estados Unidos, seja qual for a região de envio escolhida | Guarda mensagens e registros por 30 dias. Declara que não assina as cláusulas-padrão do Brasil |
| **Cloudflare** | Rede mundial, registros nos EUA e na União Europeia | O contrato de tratamento de dados não traz as cláusulas da ANPD |
| **Azure** | São Paulo | Se o contrato traz as cláusulas da ANPD: **confirmar** |
| **Asaas** | Brasil | O site do Asaas recusou a consulta automática. Ler a política de privacidade e o contrato no painel e **confirmar** se há fornecedor no exterior |

**Em que nos apoiamos.** A transferência é necessária para atender ao pedido do próprio convidado (art. 33, IX, com o
art. 7º, V). A Resolução 19/2024 preserva as hipóteses do art. 33 que não dependem de regulamento (art. 1º, parágrafo
único), e `/privacidade` traz as informações do art. 17, § 2º. O site não afirma usar cláusulas-padrão. A decisão de
adequação de 2026 (Resolução CD/ANPD 32/2026) cobre a União Europeia, não os Estados Unidos.

**Ponto fraco.** Para o aviso aos noivos, e não só para o recibo, "necessário para o contrato" é uma leitura
defensável, mas não testada. Um serviço de e-mail com servidores no Brasil eliminaria a dúvida. **Confirmar** se vale
a troca.

## 6. Cartão e PCI DSS

O navegador manda os dados do cartão à API do site, que os repassa ao Asaas sem gravar. Mesmo sem gravar, um servidor
por onde o número do cartão passa entra no escopo do PCI DSS, no questionário mais longo, o **SAQ D**. A documentação
do Asaas diz o mesmo. O site não tem certificação PCI e não pode dizer que tem.

Três caminhos, do mais simples ao mais trabalhoso:

1. **Só Pix.** Fora do escopo do PCI DSS.
2. **Cartão na página do Asaas** (checkout ou fatura hospedada). O número não passa pelo site e o escopo cai bastante.
   Exige mudar o código. O Asaas não oferece tokenização direta no navegador.
3. **Como está**, aceitando a responsabilidade do SAQ D. **Confirmar** com o Asaas o que ele exige de vocês.

O código de segurança não pode ser guardado depois da autorização, nem criptografado (PCI DSS v4.0.1, requisito
3.3.1.2). O site grava uma assinatura do envio (`orders.fingerprint`, um HMAC) para reconhecer a repetição do mesmo
pedido. Nela não entram CVV, validade, número completo, nome impresso, dados da fatura nem CPF: do cartão, só os quatro
últimos dígitos.

## 7. Se houver um incidente de segurança

Incidente é acesso indevido, vazamento, perda ou alteração de dados pessoais: chave exposta, notebook com backup
roubado, servidor invadido, e-mail mandado para a pessoa errada.

1. **Conter, na hora.** Revogar as chaves no Asaas, no Resend e na Cloudflare. Servidor suspeito: desligar o túnel,
   sem apagar nada. Anotar a hora em que souberam.
2. **Avaliar.** O que vazou e de quem? O banco tem nome, e-mail, recado e valores. CPF e cartão não ficam nele, mas quem
   controlou o servidor pode ter visto os que passaram naquele período.
3. **Comunicar, se puder causar risco ou dano relevante** (art. 5º da Resolução 15/2024; dados financeiros e senhas
   contam).

   | Prazo, em dias úteis | Regra geral | Pequeno porte |
   | --- | --- | --- |
   | Avisar a ANPD, pelo site dela (art. 6º) | 3 | 6 |
   | Avisar os convidados atingidos (art. 9º) | 3 | 6 |
   | Completar as informações (art. 6º, § 3º) | 20 | 40 |

   Na dúvida sobre o porte, usem o prazo curto. Digam o que aconteceu, quais dados, os riscos, o que já foi feito, o
   que a pessoa pode fazer e o contato.
4. **Registrar.** Todo incidente, mesmo o que não precise ser comunicado, com guarda de pelo menos 5 anos (art. 10).
5. **Voltar.** Trocar `POKEMART_IDEMPOTENCY_SECRET`, `POKEMART_ASAAS_WEBHOOK_TOKEN` e a chave SSH, reconstruir e só
   então religar.

## 8. Dinheiro, MEI e imposto: para conferir com o contador

Tudo nesta seção é **confirmar**. O site não calcula nem declara imposto.

**Conta no CPF ou no MEI?** Presente de casamento em dinheiro é doação às pessoas do casal (Código Civil, art. 538),
não venda da empresa. Receber na conta do MEI pode:

- misturar o dinheiro da pessoa com o da empresa;
- parecer faturamento. O teto do MEI é de R$ 81.000 em 2026, R$ 110.000 em 2027 e R$ 140.000 a partir de 2028
  (LC 238/2026), proporcional no ano de abertura. Passar em até 20% tira do MEI em janeiro seguinte; passar de 20% tira
  desde o começo do ano (LC 123/2006, art. 18-A, § 7º);
- levantar pergunta sobre nota fiscal, já que bancos e instituições de pagamento informam a movimentação à Receita.

Perguntem: a conta do Asaas pode ficar no CPF de um de vocês? Se ficar no MEI, como registrar que são doações? O nome em
`LEGAL_CONTROLLER_NAME` precisa bater com o dono da conta?

**Imposto de renda.** Doação recebida é rendimento isento (Lei 7.713/1988, art. 6º, XVI), mas se declara. O CPF de
quem doou não está no site: baixem o relatório do Asaas antes de encerrar a conta.

**Imposto estadual sobre doação (ITCMD).** Pela LC 227/2026:

- quem paga é quem recebe a doação (art. 157, II), ou seja, o casal;
- para dinheiro, o imposto é do **estado onde mora quem doou** (art. 159, II, a). Com convidados de vários estados,
  valem várias regras e várias faixas de isenção;
- doações da mesma pessoa se somam (art. 155). Dois presentes do mesmo convidado contam juntos.

Quase todo presente deve ficar abaixo da isenção, mas vale conferir os maiores.

**Taxas.** O Asaas desconta a tarifa do que vocês recebem, e as parcelas longas custam mais. O valor do presente é o
total pago; o que cai na conta é menor. No estorno, a tarifa pode não voltar, e a conta precisa ter saldo para a
devolução inteira.

**Recado pago.** R$ 1,00, R$ 50,00 e R$ 100,00 são descritos nos Termos como contribuição simbólica somada ao presente.
Perguntem se o contador vê aí uma prestação de serviço.

**Doação em razão do casamento.** O Código Civil tem regra própria para presente dado em vista de um casamento certo
(art. 546). Se a festa for cancelada, falem com um advogado antes de usar o dinheiro.

**Recibo.** O e-mail ao convidado diz que não é documento fiscal. Não o chamem de nota.

## 9. Listas de conferência

### Antes de ir ao ar

- [ ] Contador respondeu às perguntas da seção 8, e a conta do Asaas está no nome certo.
- [ ] `LEGAL_CONTROLLER_NAME` e `LEGAL_CONTACT_EMAIL` preenchidos, e o e-mail recebe mensagens.
- [ ] `/privacidade` e `/termos` abertos no endereço de verdade, sem aviso de preenchimento, com o contato clicável.
- [ ] Política do Asaas lida, e contratos de tratamento de dados da Cloudflare, do Resend e da Azure aceitos ou
      guardados.
- [ ] Decisão sobre o cartão (seção 6) tomada.
- [ ] Verificação em duas etapas no GitHub, na Azure, na Cloudflare, no Asaas, no Resend e nas caixas de e-mail do
      casal.
- [ ] `/admin` e `/api/admin/summary` pedem login numa janela anônima.
- [ ] Pedido de teste pago, estornado e apagado pelo botão do painel.
- [ ] Nome que aparece na fatura do cartão conferido no teste, para o convidado reconhecer a cobrança.
- [ ] Lista de exclusões criada, e lembretes na agenda: cópia semanal, faxina de cópias com 30 dias e **25/11/2027**.

### Enquanto o site estiver no ar

- [ ] Toda semana: ler o canal de atendimento e o mural, copiar o backup e apagar as cópias com mais de 30 dias.
- [ ] Mudou a Política de um jeito que atinge dados já recebidos: avisar por e-mail, antes, quem fez pedido. O site não
      manda esse aviso sozinho.

### Em 25/11/2027

- [ ] Relatórios do Asaas baixados para o contador.
- [ ] Expurgo rodado e backups trocados ([`DEPLOY.md`, seção 11](DEPLOY.md#11-apagar-os-dados-e-encerrar)).
- [ ] Cópias fora do servidor e avisos de presente nas caixas de e-mail apagados.
- [ ] Saída do script e lista de exclusões guardadas. Nenhuma das duas tem nome.

## 10. O que o código garante e o que depende de vocês

| O código faz | Vocês fazem |
| --- | --- |
| Não grava CPF, cartão, endereço, telefone nem IP | Responder ao canal em 15 dias |
| Não publica nome completo nem valores | Apagar avisos na caixa de e-mail e cópias fora do servidor |
| Recusa pedido sem o aceite da versão vigente | Rodar o expurgo em 25/11/2027 |
| Apaga um pedido pelo painel, até dos bytes do arquivo | Refazer exclusões depois de restaurar um backup |
| Apaga backups do servidor com mais de 30 dias | Avisar a ANPD e os convidados em caso de incidente |
| Falha o build se `/privacidade` não listar o que grava no navegador | Rever textos e contratos quando algo mudar |

## Fontes

Consultadas em dezembro de 2026.

- [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) e
  [Marco Civil](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm), no Planalto
- [ANPD: petição de
  titular](https://www.gov.br/anpd/pt-br/canais_atendimento/cidadao-titular-de-dados/denuncia-peticao-de-titular-referente-lgpd)
- Resoluções CD/ANPD 2/2022, 15/2024, 18/2024, 19/2024 e 32/2026, e o guia da ANPD sobre legítimo interesse
  (02/02/2024), em [gov.br/anpd](https://www.gov.br/anpd/pt-br)
- Circular BCB 3.978/2020 (arts. 28, 30 e 67) e Regulamento do Pix, Resolução BCB 1/2020 (arts. 40 a 42: devolução em
  até 90 dias), em [bcb.gov.br](https://www.bcb.gov.br/estabilidadefinanceira/buscanormas)
- LC 123/2006, LC 227/2026, LC 238/2026, Lei 7.713/1988, Lei 15.352/2026 e Código Civil, em
  [planalto.gov.br](https://www.planalto.gov.br)
- [Asaas: PCI DSS](https://docs.asaas.com/docs/pci-dss) e PCI SSC, perguntas 1280 e 1319
- Resend: [segurança e privacidade](https://resend.com/security/gdpr) e [contrato de
  dados](https://resend.com/legal/dpa)
- Cloudflare: contrato de tratamento de dados v6.4 e
  [ofuscação de e-mail](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/)

Não conferido na fonte: política de privacidade do Asaas, a tese do STF sobre o art. 19 do Marco Civil (Tema 987) e as
cláusulas brasileiras no contrato da Microsoft.
