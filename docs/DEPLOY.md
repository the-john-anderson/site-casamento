# Colocar o site no ar

Do zero ao primeiro Pix de verdade. Reserve uma tarde e siga a ordem: cada passo usa algo do anterior. Onde aparecer
`seu-dominio.com`, troque pelo de vocês.

```text
convidado ──https──> Cloudflare ──túnel──> cloudflared ──> nginx ──> API ──> SQLite
                     (cache, Access)       └────────── servidor na Azure ─────────┘
```

O servidor não abre nenhuma porta para a internet além do SSH: quem chama a Cloudflare é ele.

> Menus e nomes de botões da Azure, Cloudflare, Asaas e Resend mudam. Se um nome não bater, procure o equivalente. Preços
> e limites de planos gratuitos também mudam: confira na página de cada serviço.

**Tenha em mãos:** e-mail da faculdade, conta no GitHub, conta no Asaas e um gerenciador de senhas para os segredos.
Antes de abrir a conta de produção no Asaas, pergunte a um contador se ela deve ficar no CPF de um de vocês ou no MEI: os
motivos estão em [`LGPD_COMPLIANCE.md`](LGPD_COMPLIANCE.md#8-dinheiro-mei-e-imposto-para-conferir-com-o-contador).

## Configuração do repositório

Faça uma vez, assim que o repositório existir no GitHub. Sem isto, o CI roda, mas não impede ninguém de publicar código
reprovado.

- [ ] **Visibilidade e plano.** No GitHub Free, a proteção de branch só funciona em repositório **público**. Em
      repositório privado é preciso o GitHub Pro, que vem no [Student Pack](https://education.github.com/pack).
- [ ] **Proteção da `main`**, em **Settings > Branches**: exigir pull request, exigir que as checagens passem, proibir
      `force push` e exclusão, e não permitir exceção para administradores (**Do not allow bypassing**). Se só uma pessoa
      mexe no código, deixe em zero as aprovações exigidas: o GitHub não deixa aprovar o próprio PR.
- [ ] **Checagens obrigatórias**, com estes nomes exatos. Elas só aparecem na busca depois de rodarem uma vez:
  - `Backend / qualidade`, `Backend / testes` e `Scripts`
  - `Frontend / qualidade`, `Frontend / testes`, `Frontend / build` e `E2E (docker compose + Playwright)`
  - `pip-audit`, `npm audit`, `Semgrep (OWASP)`, `gitleaks`, `Workflows e configuração` e `Trivy (imagens)`
- [ ] **Dependabot alerts** e **Dependabot security updates** ligados em **Settings > Advanced Security**. O
      `.github/dependabot.yml` só ajusta os PRs de segurança; quem os liga é esta tela.
- [ ] **Secret scanning** e **Push protection** ligados na mesma tela: o GitHub avisa se uma chave conhecida aparecer no
      histórico e barra o `push` que levaria uma nova. É gratuito em repositório público e completa o `gitleaks`, que roda
      no commit e no CI.
- [ ] **[Renovate](https://github.com/apps/renovate)** instalado só neste repositório. É ele que abre os PRs de versão nova.
- [ ] **Teste:** abra um PR com um erro de lint e confirme que o botão de merge fica bloqueado.

Renomeou um job do CI? Troque o nome aqui e na proteção: uma checagem que não existe mais bloqueia todos os PRs.

## 1. Servidor na Azure

1. Ative a [Azure for Students](https://azure.microsoft.com/free/students/) com o e-mail da faculdade. Não pede cartão.
2. Em **Cost Management > Budgets**, crie um alerta de gasto. Se o crédito acabar, a máquina para. Confira também a data
   de validade da assinatura: ela precisa passar de 29/05/2027.
3. Abra o **Cloud Shell** (bash) e crie a máquina:

   ```bash
   az group create --name casamento --location brazilsouth
   az vm create --resource-group casamento --name pokemart --location brazilsouth \
     --image Ubuntu2404 --size Standard_B2ats_v2 --os-disk-size-gb 64 \
     --admin-username noivos --generate-ssh-keys --public-ip-sku Standard
   ```

   Se o tamanho não estiver disponível, liste outros com
   `az vm list-skus --location brazilsouth --size Standard_B --output table`. Baixe a chave `~/.ssh/id_rsa` do Cloud
   Shell para o seu computador e guarde com cuidado.
4. Em **pokemart > Networking**, edite a regra da porta 22 e troque a origem por **My IP address**. Não crie regra para
   80 nem 443. Se um dia o SSH parar de responder, o IP da sua internet mudou: atualize a regra.
5. Entre com `ssh noivos@IP_DA_MAQUINA` e crie memória de troca, porque construir o site usa mais do que a máquina tem:

   ```bash
   sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

6. Instale o Docker Engine e o plugin Compose pelo
   [guia oficial do Ubuntu](https://docs.docker.com/engine/install/ubuntu/). Depois rode `sudo usermod -aG docker noivos`,
   saia e entre de novo. `docker compose version` precisa responder.
7. Baixe o projeto. Se o repositório for público:

   ```bash
   git clone https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git site-casamento
   ```

   Se for privado, crie antes uma
   [deploy key](https://docs.github.com/authentication/connecting-to-github-with-ssh/managing-deploy-keys) só de leitura e
   use o endereço SSH:

   ```bash
   git clone git@github.com:SEU_USUARIO/SEU_REPOSITORIO.git site-casamento
   ```

   Nos dois casos, crie o `.env`:

   ```bash
   cd site-casamento
   cp .env.example .env && chmod 600 .env
   ```

O `.env` é preenchido ao longo dos próximos passos. **Mantenha as aspas simples**: a chave do Asaas começa com `$` e, sem
elas, chega errada ao site. Já gere os dois segredos aleatórios, um para cada variável:

```bash
openssl rand -hex 32   # POKEMART_IDEMPOTENCY_SECRET
openssl rand -hex 32   # POKEMART_ASAAS_WEBHOOK_TOKEN
```

## 2. Domínio

1. Peça o [GitHub Student Pack](https://education.github.com/pack) e resgate uma das ofertas de domínio grátis por um
   ano. Confira se o ano cobre o casamento e desligue a renovação automática se não quiser pagar depois.
2. Crie uma conta gratuita na [Cloudflare](https://dash.cloudflare.com), ative a verificação em duas etapas e adicione o
   domínio.
3. No site onde o domínio foi registrado, troque os **nameservers** pelos dois que a Cloudflare mostrar. A ativação pode
   levar algumas horas.
4. No `.env`: `SITE_URL='https://seu-dominio.com'`, sem barra no final.
5. Ainda no `.env`, diga quem responde pelos dados pessoais. Os três valores aparecem em `/privacidade` e `/termos`, e sem
   os dois obrigatórios o Compose não sobe:
   - `LEGAL_CONTROLLER_NAME`: nome completo de quem responde, ou a razão social;
   - `LEGAL_CONTACT_EMAIL`: o e-mail que recebe pedidos sobre dados pessoais e estorno. Precisa ser uma caixa de entrada
     que vocês leem, porque o Resend só envia. Há 15 dias para responder;
   - `LEGAL_CONTROLLER_DOCUMENT`: opcional, só CNPJ. Fica público no site: nunca coloque CPF.

`SITE_URL` e `LEGAL_CONTACT_EMAIL` vão também para o recibo que o convidado recebe: o Compose os repassa à API como
`POKEMART_SITE_URL` e `POKEMART_CONTACT_EMAIL`. Não é preciso criar essas duas no `.env`.

## 3. Cloudflare

### Túnel

1. Em **Networking > Tunnels**, crie um túnel chamado `pokemart`.
2. Copie só o token do comando de instalação (o texto longo que começa com `eyJ`) para `CLOUDFLARE_TUNNEL_TOKEN`. Não rode
   o comando: o Compose já faz isso. O túnel aparece como desconectado até o passo 6.
3. Na aba **Routes** do túnel, use **Add route > Published application**: domínio `seu-dominio.com`, sem subdomínio e sem
   path, **Service URL** `http://frontend:8080`. O registro de DNS é criado sozinho.

### Access: a tranca do `/admin`

O painel tem nome completo e e-mail dos convidados. A tela e a API precisam da tranca, **na mesma aplicação**, porque o
site confere um único código AUD.

1. Em **Zero Trust > Access controls > Applications**, crie uma aplicação **Self-hosted** chamada `Poké Mart admin`.
2. Adicione **dois** endereços públicos: `seu-dominio.com` com path `admin*` e `seu-dominio.com` com path `api/admin*`.
   Não use `admin/*`: a barra deixaria o próprio `/admin` de fora.
3. Crie uma política **Allow** com a regra **Emails** e só os e-mails de vocês dois. O login por código no e-mail (One-time
   PIN) já basta. Sessão de 24 horas é um bom valor.
4. Preencha o `.env`:
   - `POKEMART_CF_ACCESS_AUD`: o **Application Audience (AUD) Tag** da aplicação;
   - `POKEMART_CF_ACCESS_TEAM_DOMAIN`: `https://SEU-TIME.cloudflareaccess.com`, em minúsculas e sem barra no final (o nome
     do time está nas configurações do Zero Trust);
   - `POKEMART_ADMIN_EMAILS`: os mesmos e-mails da política, com vírgula entre eles.

Não proteja `/api/*` inteiro: o checkout e o webhook do Asaas parariam.

### Cache e segurança

1. Em **Caching > Cache Rules**, crie nesta ordem:

   | Nome | Quando | Ação |
   | --- | --- | --- |
   | API nunca | URI Path *starts with* `/api` | **Bypass cache** |
   | Admin nunca | URI Path *starts with* `/admin` | **Bypass cache** |
   | Mídia | URI Path *starts with* `/assets/` | **Eligible for cache**, respeitando o TTL da origem |

   Nunca use "Cache Everything" no site todo: pedidos de um convidado poderiam aparecer para outro.
2. Em **SSL/TLS**:
   - **Overview:** modo **Full (strict)**. O trecho entre a Cloudflare e o servidor já vai criptografado pelo túnel em
     qualquer modo, mas este é o único que nunca aceita uma origem sem certificado válido, caso um dia o site saia do
     túnel.
   - **Edge Certificates:** ligue **Always Use HTTPS**, **TLS 1.3** e versão mínima do TLS **1.2**.

   É a Cloudflare que leva quem digita `http://` para `https://`: o nginx fica atrás do túnel, só fala HTTP dentro do
   servidor e não tem como redirecionar sem risco de laço. A partir da primeira visita, o cabeçalho HSTS do site faz o
   navegador ir direto para HTTPS por um ano. Ele vale também para os **subdomínios** do endereço do site: se usar o domínio
   principal, todo subdomínio dele precisa ter HTTPS.
3. **Desligue** o que altera as páginas no caminho, porque atrapalha o site ou é barrado pela política de segurança dele
   (CSP): **Rocket Loader**, **Email Address Obfuscation** e a instalação automática do **Web Analytics**. O segundo já
   vem ligado e esconderia o e-mail de contato de `/privacidade` e `/termos`. O terceiro mediria a audiência, o que a
   Política de Privacidade diz que o site não faz.
4. Deixe o **Bot Fight Mode** desligado: ele pode barrar o webhook do Asaas.

## 4. Resend (e-mails)

1. Crie a conta no [Resend](https://resend.com) e adicione o domínio em **Domains**.
2. Copie os registros DNS mostrados (SPF, DKIM e, se houver, MX) para **DNS** na Cloudflare, todos como **DNS only**
   (nuvem cinza). Espere o status **Verified**.
3. Crie também um registro TXT `_dmarc` com `v=DMARC1; p=none;`, que ajuda a não cair no spam.
4. Em **API Keys**, crie uma chave com permissão **Sending access** só para esse domínio.
5. No `.env`: `POKEMART_RESEND_API_KEY`, `POKEMART_EMAIL_FROM` (um endereço do domínio verificado, sozinho ou como
   `Nome <endereço>`; a API não sobe com o domínio de exemplo do modelo) e `POKEMART_COUPLE_EMAILS` (quem recebe o aviso de
   presente).

## 5. Asaas em modo de teste

O sandbox é outra conta, com dinheiro de mentira. Teste tudo nele antes.

1. Crie a conta em [sandbox.asaas.com](https://sandbox.asaas.com), cadastre uma **chave Pix** nela e gere uma chave de API
   em **Integrações**. A chave de API aparece uma única vez: guarde no gerenciador de senhas.
2. No `.env`: `POKEMART_ASAAS_BASE_URL='https://api-sandbox.asaas.com'` (sem `/v3`) e
   `POKEMART_ASAAS_API_KEY='$aact_...'`.
3. Suba o site (passo 6) e volte para criar o webhook em **Integrações > Webhooks**:

   | Campo | Valor |
   | --- | --- |
   | URL | `https://seu-dominio.com/api/webhooks/asaas` |
   | E-mail | o de vocês: o Asaas avisa se a fila parar |
   | Versão da API | v3 |
   | Token de autenticação | o mesmo de `POKEMART_ASAAS_WEBHOOK_TOKEN` |
   | Tipo de envio | **Sequencial** |
   | Webhook ativo | sim |
   | Fila de sincronização | ativada (não interrompida) |

   Eventos, todos de **Cobranças**: `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`, `PAYMENT_OVERDUE`, `PAYMENT_DELETED`,
   `PAYMENT_REPROVED_BY_RISK_ANALYSIS`, `PAYMENT_CREDIT_CARD_CAPTURE_REFUSED`, `PAYMENT_REFUNDED` e
   `PAYMENT_CHARGEBACK_REQUESTED`.

**Sem webhook não há confirmação.** Um pedido só vira pago quando o Asaas avisa. Se o site ficar fora do ar, os avisos se
acumulam. Depois de 15 falhas seguidas o Asaas interrompe a fila e manda um e-mail: reative-a nessa mesma tela em até 14
dias, porque avisos mais velhos que isso são apagados.

**Split (opcional).** Para mandar parte de cada presente direto para outra conta Asaas, use o `walletId` dela, em
percentual ou em valor fixo (`fixedValue`, o total por pedido: no parcelado, o Asaas o divide entre as parcelas):

```dotenv
POKEMART_ASAAS_SPLIT='[{"walletId":"ID-DA-CARTEIRA","percentualValue":50}]'
```

## 6. Subir

```bash
docker compose config --quiet    # reclama se faltar algo no .env
docker compose up --detach --build --wait
docker compose ps                # todos "healthy"
```

A primeira construção demora vários minutos. O `COMPOSE_FILE` do `.env` já escolhe a camada de produção. A API confere a
configuração ao iniciar e se recusa a subir com pagamento simulado ou segredo curto; o motivo fica em
`docker compose logs backend`.

Confira:

- [ ] `https://seu-dominio.com` abre, com a prévia certa ao colar o link no WhatsApp.
- [ ] `https://seu-dominio.com/privacidade` e `https://seu-dominio.com/termos` mostram o nome e o e-mail certos, sem aviso
      de preenchimento. Mande uma mensagem para esse e-mail e confirme que ela chega.
- [ ] Numa janela anônima, `https://seu-dominio.com/admin` **e** `https://seu-dominio.com/api/admin/summary` pedem o login
      da Cloudflare. Se qualquer um dos dois abrir direto, pare e refaça o Access.
- [ ] Um pedido por Pix no sandbox, com o pagamento confirmado pelo painel do Asaas, muda a tela para pago sozinha,
      publica o recado e envia os dois e-mails. O recibo traz o contato e o link da Política de Privacidade.
- [ ] Um pedido com
      [cartão de teste](https://docs.asaas.com/docs/testando-pagamento-com-cart%C3%A3o-de-cr%C3%A9dito) é aprovado.

## 7. Virar para produção

1. Na conta Asaas de verdade, no CPF ou no CNPJ que o contador indicou, termine a aprovação do cadastro, ative a
   verificação em duas etapas e cadastre uma **chave Pix**. Sem ela, o QR Code não é gerado.
2. Confira em **Minha conta > Taxas** o que é descontado de Pix e cartão: as taxas são de vocês, não do convidado. O site
   oferece até 21x sem juros em Visa e Mastercard e até 12x nas outras bandeiras. Se a taxa das parcelas longas pesar,
   baixe o máximo no `.env`, por exemplo `POKEMART_PAYMENT_MAX_INSTALLMENTS='12'`.
3. Gere uma chave de API de produção e crie o webhook de novo, igual ao do passo 5, com um **token novo**.
4. No `.env`, troque `POKEMART_ASAAS_BASE_URL` por `https://api.asaas.com` e atualize a chave, o token e, se usar, o split
   (as carteiras do sandbox não valem aqui).
5. Apague os pedidos de teste. Isto remove o banco, **sem volta**. Os backups ficam em outro volume; os feitos até aqui
   são de teste, não os restaure depois:

   ```bash
   docker compose down
   docker volume rm pokemart_data
   docker compose up --detach --build --wait
   ```

6. **Primeiro teste de verdade:** com o celular de um de vocês, escolha um item, digite R$ 5,00, escreva um Recado Comum
   (mais R$ 1,00) e pague o Pix. Confira a tela de sucesso, o mural, os dois e-mails, o `/admin` e o extrato do Asaas.
7. Estorne o pagamento pelo painel do Asaas. Em instantes o recado sai do mural e o pedido aparece como estornado.
8. No `/admin`, abra os detalhes desse pedido e use **Apagar dados pessoais**. É o que vocês farão se um convidado pedir.
9. Percorra a lista "Antes de ir ao ar" de [`LGPD_COMPLIANCE.md`](LGPD_COMPLIANCE.md#9-listas-de-conferência). Só então
   mande o link para a família.

O Asaas desabilita uma chave de API que passa **3 meses sem uso**. Se o site ficar muito tempo parado antes da divulgação,
faça outro Pix pequeno de vez em quando.

## 8. Backup

O container `backup` copia o banco ao iniciar e depois uma vez por dia, e guarda 30 dias. Isso protege de erro, não da
perda do servidor: **copie para fora toda semana**, e todo dia perto da festa. O arquivo tem nome e e-mail de quem
presenteou, então a cópia já sai criptografada com uma senha que o `gpg` pede (guarde-a no gerenciador). No seu computador,
que pode ser Linux, Mac com `gnupg` instalado ou Windows com o Git Bash:

```bash
copia="pokemart-$(date +%F).db.gz.gpg"
ssh noivos@IP_DA_MAQUINA \
  'cd site-casamento && docker compose exec -T backup sh -c "cat \$(ls -1 /backups/pokemart-*.db.gz | tail -n 1)"' \
  | gpg --symmetric --cipher-algo AES256 --output "$copia"
gpg --decrypt "$copia" | gzip -t && ls -lh "$copia"
```

**Apague as cópias com mais de 30 dias**, também da nuvem e da lixeira: é o prazo que a Política de Privacidade promete.

Para fazer um backup agora: `docker compose exec -e BACKUP_INTERVAL_SECONDS=0 backup sqlite_backup.sh`.

### Restaurar

Treine uma vez antes de divulgar o site.

```bash
docker compose stop backend backup
docker compose run --rm --no-deps backup sh
```

Dentro do container, com o nome do backup escolhido:

```sh
ls -1 /backups
arquivo=/backups/pokemart-AAAAMMDDTHHMMSSZ.db.gz
rm -f /data/restaurado.db
gzip -t "$arquivo" && gzip -dc "$arquivo" > /data/restaurado.db \
  && sqlite3 /data/restaurado.db 'PRAGMA integrity_check; SELECT count(*) FROM orders;'
```

A resposta precisa ser `ok` e, na linha de baixo, um número de pedidos que faça sentido. **Qualquer outra coisa, pare**:
saia com `exit` e suba o site como estava. Deu certo? Troque o banco, ainda dentro do container:

```sh
antes="/data/antes-$(date +%s)"
test -s /data/restaurado.db && mkdir "$antes" && mv /data/pokemart.db* "$antes"/ \
  && mv /data/restaurado.db /data/pokemart.db
exit
```

E de volta ao servidor: `docker compose up --detach --wait`. O `mv` com `*` é importante: os arquivos `-wal` e `-shm`
antigos, junto do banco restaurado, o corromperiam.

Pedidos feitos depois do backup somem, e os pagos ou estornados depois dele voltam ao estado antigo: o Asaas já entregou
esses avisos e não os repete sozinho. Compare os pendentes e os pagos do `/admin` com o extrato do Asaas.

**O backup também traz de volta o que foi apagado depois dele.** Com o site no ar e conferido:

1. Apague de novo, no `/admin`, os dados de cada pedido da
   [lista de exclusões](LGPD_COMPLIANCE.md#lista-de-exclusões). Se o prazo de 25/11/2027 já passou, repita o passo 11.
2. Oculte de novo, na aba **Mural**, os recados que vocês tinham ocultado.
3. Remova o banco antigo, que ficou guardado com os dados de todos:

   ```bash
   docker compose exec -T backup sh -c 'rm -rf /data/antes-*'
   ```

Se o backup está só no seu computador, mande-o antes para o servidor:

```bash
gpg --decrypt pokemart-2027-05-01.db.gz.gpg | ssh noivos@IP_DA_MAQUINA 'cd site-casamento \
  && docker compose run --rm --no-deps -T backup sh -c "cat > /backups/pokemart-19700101T000000Z.db.gz"'
```

Depois de restaurar, apague essa cópia do servidor, porque ali ela duraria mais 30 dias:
`docker compose exec -T backup rm /backups/pokemart-19700101T000000Z.db.gz`.

## 9. Atualizar e voltar atrás

Só atualize com o CI verde, e evite a semana do casamento.

```bash
cd site-casamento
docker compose exec -e BACKUP_INTERVAL_SECONDS=0 backup sqlite_backup.sh
git rev-parse --short HEAD          # anote: é para onde voltar
git pull --ff-only
docker compose build --no-cache
docker compose up --detach --wait
docker image prune --force
```

O `--no-cache` é necessário: sem ele, as correções de segurança do Alpine ficam congeladas no cache, e o CI aprova
imagens mais novas que as do servidor.

O site fica alguns segundos fora do ar. Se algo quebrar, volte ao commit anotado:

```bash
git switch --detach COMMIT_ANOTADO
docker compose up --detach --build --wait
```

Se a versão nova tiver mudado o formato do banco, restaure também o backup feito antes. Para sair do modo "detached"
depois: `git switch main`.

Trocou artes? Em **Caching > Configuration**, na Cloudflare, use **Purge Everything**.

Uma vez por mês, mesmo sem versão nova, reconstrua as imagens para receber as correções de segurança, limpe o cache antigo
e reinicie, porque algumas correções do Ubuntu, que ele instala sozinho, só valem depois disso. O site volta sozinho.

```bash
docker compose build --no-cache
docker compose up --detach --wait
docker image prune --force
docker builder prune --force --filter until=168h
sudo reboot
```

## 10. Quando algo der errado

| Sintoma | Onde olhar |
| --- | --- |
| Site fora do ar (erro 1033 ou 502 da Cloudflare) | `docker compose ps` e `docker compose logs --tail 50 cloudflared` |
| "Serviço indisponível" | `docker compose logs --tail 100 backend` |
| Pix pago, tela parada em pendente | Fila de webhooks no Asaas. Interrompida? Reative: os avisos guardados chegam e o pedido confirma |
| Webhook com erro 401 | O token no Asaas é diferente de `POKEMART_ASAAS_WEBHOOK_TOKEN` |
| Webhook com erro 403 | A Cloudflare barrou. Veja **Security > Events** e [libere os IPs do Asaas](https://docs.asaas.com/docs/bloqueio-do-firewall-na-cloudflare) |
| E-mails não chegam | O domínio no Resend está **Verified**? Olhe também **Emails** no painel. O plano gratuito tem cota por dia, e cada destinatário conta. O site tenta de novo por 3 dias, com intervalos de até 1 hora; depois desiste e registra `email_failed` em `docker compose logs backend` |
| Cartão "em pausa", Pix normal | Muitos cartões recusados em pouco tempo, provavelmente alguém testando cartões roubados: procure `card_brake_tripped` em `docker compose logs backend`. Volta sozinho em até 10 minutos depois que as recusas param. Uma rede sozinha para antes do site inteiro: se só um convidado reclama, é ela. Para mudar o limite, acrescente `POKEMART_RATE_LIMIT_CARD_DECLINES` ao `backend` em `docker-compose.prod.yml` |
| Total do `/admin` diferente do Asaas | Vale o extrato do Asaas. Os totais do site são brutos: não descontam taxas nem estorno **parcial**. E um pedido contestado no cartão fica como estornado mesmo que vocês ganhem a contestação (o log mostra `paid_event_after_refund`) |
| `/admin` pede login e depois dá erro de acesso | `POKEMART_CF_ACCESS_AUD`, `POKEMART_CF_ACCESS_TEAM_DOMAIN` ou `POKEMART_ADMIN_EMAILS` |
| `backup` como *unhealthy* | `docker compose logs --tail 50 backup`. "Espaço insuficiente" quer dizer disco quase cheio: libere espaço antes que o site pare de gravar |
| Convidados na mesma rede veem "muitas tentativas" | Na festa, todos saem pelo mesmo IP do Wi-Fi. Aumente `POKEMART_RATE_LIMIT_ORDERS` no `backend` em `docker-compose.prod.yml` antes do evento |

Mudou o `.env`? Rode `docker compose up --detach` de novo: um `restart` não relê o arquivo. Se mudou `SITE_URL` ou algum
`LEGAL_...`, acrescente `--build`, porque esses valores são gravados nas páginas durante a construção.

**Vazou uma chave?** Revogue-a no painel do serviço primeiro, gere outra, troque no `.env` e suba de novo. Se dados de
convidados podem ter sido expostos, siga também o
[plano de incidentes](LGPD_COMPLIANCE.md#7-se-houver-um-incidente-de-segurança): há prazo para avisar.

## 11. Apagar os dados e encerrar

`/privacidade` promete que os dados pessoais saem do site em **25/11/2027**, 180 dias depois da festa. Nada faz isso
sozinho: coloquem um lembrete na agenda dos dois. O `scripts/lgpd_purge.py` apaga nome, e-mail, apelido, recado e o
resto do que identifica alguém, e deixa presentes, valores e datas. Com o site no ar, no servidor:

```bash
cd site-casamento
# 1. Simula: só conta, sem mudar nada. Funciona em qualquer data
docker compose exec -T backend python - --dry-run < scripts/lgpd_purge.py
# 2. Apaga. Antes do prazo, recusa
docker compose exec -T backend python - < scripts/lgpd_purge.py
# 3. Os backups antigos ainda têm os dados: remove todos e faz um novo, já limpo
docker compose exec -T backup sh -c 'rm -f /backups/pokemart-*.db.gz'
docker compose exec -e BACKUP_INTERVAL_SECONDS=0 backup sqlite_backup.sh
```

O passo 2 não tem volta. A saída só traz contagens: guardem-na como registro. Se ela avisar que sobraram pedidos à
espera de pagamento, rodem de novo quando eles vencerem; o passo 3 fica para depois disso.

Falta o que o script não alcança: as cópias no computador e na nuvem, uma pasta `antes-*` de alguma restauração (seção
8) e os avisos de presente na caixa de e-mail de vocês. A Política promete que tudo isso também sai.

**Um convidado pediu antes?** Use o botão **Apagar dados pessoais** nos detalhes do pedido, no `/admin`. Com o painel
fora do ar, o script faz o mesmo:

```bash
docker compose exec -T backend python - --order CODIGO-DO-PEDIDO < scripts/lgpd_purge.py
```

### Desligar de vez

1. Baixem do Asaas os relatórios que o contador pedir.
2. Desativem o túnel na Cloudflare, para não entrar pedido novo, e rodem o passo 2 com `--include-pending`, que inclui
   os pedidos ainda não pagos. Não usem essa opção com o site recebendo pedidos.
3. Apaguem as cópias e os avisos citados acima. Se quiserem guardar o banco, façam a cópia só depois do expurgo.
4. Apaguem a máquina com `az group delete --name casamento` e revoguem as chaves do Asaas, do Resend e da Cloudflare.
