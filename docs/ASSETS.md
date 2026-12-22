# Assets finais

O site já funciona com artes provisórias. Esta é a lista exata do que gerar no Gemini/Veo e de como colocar no lugar.
Guarde os originais em `media-src/` na raiz do projeto: a pasta está no `.gitignore`.

## Resumo

| O quê | Quantidade | Entregue como | Vai para |
| --- | --- | --- | --- |
| Vídeos dos atos | 3 | `.mp4` 16:9 (ex.: 1920x1080) | `frontend/public/assets/scroll-world/` (o script gera) |
| Sprites da lojinha | 15 | `.png`, `.webp` ou `.jpg` com o nome da tabela | `frontend/public/assets/sprites/` (o script gera) |
| Imagem do WhatsApp | 1 | `og-image.png`, 1200x630 | `frontend/public/assets/og-image.png` |
| Trilha | 1 | `bgm-pokemart.ogg`, 30 a 60 s, em loop | `frontend/public/assets/audio/bgm-pokemart.ogg` |

Não use personagens, logotipos nem músicas de jogos existentes: peça sempre arte original "no estilo RPG 16-bit".

## 1. Vídeos (Veo)

Proporção 16:9, sem texto, sem cortes de câmera e com a ação **no terço central**: no celular as laterais são cortadas.
Mantenha as mesmas roupas e cores dos personagens nos três vídeos.

| Arquivo | Ato | Tema do prompt |
| --- | --- | --- |
| `ato1-encontro.mp4` | Encontro | Dois personagens em pixel art 16-bit se aproximam por lados opostos de uma vila de RPG ao entardecer e se encontram no centro |
| `ato2-pedido.mp4` | Pedido | O casal no centro de uma clareira com vaga-lumes; um se ajoelha com um anel e corações de pixel sobem |
| `ato3-altar.mp4` | Altar | O casal num altar florido, pétalas caindo; o centro superior fica limpo, porque o site escreve ali os nomes e a data |

Com o [uv](https://docs.astral.sh/uv/) e o FFmpeg instalados, na raiz do projeto:

```bash
uv run scripts/pixel_postprocess.py \
  --act1 media-src/ato1-encontro.mp4 \
  --act2 media-src/ato2-pedido.mp4 \
  --act3 media-src/ato3-altar.mp4
```

O script extrai 72 frames no total, reduz a paleta, amplia sem borrar para 960x540 e grava `frame_000.webp` a
`frame_071.webp` e o `manifest.json`. Opções úteis:

| Opção | Padrão | Para quê |
| --- | --- | --- |
| `--frames` | 72 | De 60 a 90 frames no total |
| `--colors` | 64 | Cores da paleta (8 a 256). Menos cores, arquivos menores |
| `--grid-width` | 240 | Tamanho dos "pixels": 160, 192, 240, 320 ou 480. Quanto menor, mais quadriculado |
| `--dither` | desligado | Pontilhado nos degradês. Deixa os arquivos maiores |
| `--budget-mb` | 4.0 | Avisa se o total passar desse tamanho |

## 2. Sprites

Um objeto por imagem, centralizado, visto de frente ou em leve 3/4, sem sombra no chão e sem texto. Gere quadrado, em
1024x1024. O resultado final é **WebP de 128x128 com fundo transparente**: o script recorta, centraliza e converte. Se o
gerador não entregar transparência, peça fundo de **uma cor só** que não apareça no objeto, como verde-limão: o script
apaga essa cor na imagem toda, inclusive dentro do objeto. Nesse caso prefira PNG, porque o JPG mistura as cores na
borda, e confira cada sprite antes de publicar: se sobrar um contorno da cor do fundo, gere de novo com bordas nítidas.

Comece todos os prompts com: *"Sprite de item de RPG em pixel art 16-bit original, contorno escuro, paleta vibrante,
objeto único centralizado, fundo transparente:"*

| Arquivo | Item | Tema do prompt |
| --- | --- | --- |
| `sofa-soneca.webp` | Sofá da Soneca Lendária | Sofá enorme e fofo, de olhos fechados, dormindo com um balãozinho de sono |
| `tv-tela-gigante.webp` | TV Grande Demais Para a Parede | TV gigantesca, maior que o móvel que a segura |
| `panela-de-pressao.webp` | Panela de Pressão Psicológica | Panela de pressão tremendo, com vapor e cara de nervosa |
| `air-fryer.webp` | Air Fryer Nível 100 | Air fryer com aura brilhante de monstrinho no nível máximo |
| `kit-ifood.webp` | Kit Emergência Queimei o Jantar | Sacola de entrega com um frasco de poção de cura e um hambúrguer |
| `colchao-da-paz.webp` | Colchão da Paz Mundial | Colchão king com uma bandeirinha branca e uma pomba |
| `coberta-dupla.webp` | Coberta Anti-Roubo de Madrugada | Cobertor dobrado com cadeado e brilho de escudo |
| `protetor-auricular.webp` | Protetor de Ouvido Anti-Ronco | Par de protetores de ouvido bloqueando uma onda sonora |
| `cadeira-gamer.webp` | Cadeira Gamer Que Prometia Curar a Lombar | Cadeira gamer com LED colorido e um curativo na lombar |
| `teclado-barulhento.webp` | Teclado Mecânico do Divórcio | Teclado mecânico com teclas saltando e raios de barulho |
| `robo-aspirador.webp` | Robô Aspirador com Nome de Gente | Robô aspirador redondo com olhinhos e crachá em branco |
| `lava-loucas.webp` | Lava-Louças, a Terapeuta do Casal | Lava-louças aberta, com pratos brilhando e um coração de bolhas |
| `jantar-romantico.webp` | Jantar Chique com Porção Minúscula | Prato enorme com um único camarão, vela e três garfos |
| `passagem-aventura.webp` | Passagem Para Bem Longe do Grupo da Família | Bilhete de avião com asas ao lado de uma malinha |
| `ima-de-geladeira.webp` | Ímã de Geladeira Obrigatório | Ímã de lembrança em forma de ilha tropical com brilho de item raro |

```bash
uv run scripts/pixel_postprocess.py --sprites media-src/sprites/
```

O nome do arquivo de origem precisa ser o da tabela; a extensão pode ser `.png`, `.webp` ou `.jpg`. Dá para mandar só
alguns por vez: o script diz quais faltam.

## 3. Imagem do WhatsApp

`og-image.png`, exatamente **1200x630**, PNG, de preferência com menos de 300 KB. Tema: John e Laila em pixel art no
altar ao entardecer, com o texto grande "John & Laila" e "29 de Maio de 2027". Deixe margem nas bordas, porque o
WhatsApp às vezes corta a imagem em quadrado.

```bash
cp media-src/og-image.png frontend/public/assets/og-image.png
```

## 4. Trilha

`bgm-pokemart.ogg`: chiptune 16-bit suave, original, instrumental, 30 a 60 segundos, com fim que emenda no começo. Se
vier em MP3 ou WAV, converta e nivele o volume:

```bash
ffmpeg -i media-src/trilha.wav -af loudnorm=I=-20:TP=-2 -ar 44100 -c:a libvorbis -q:a 3 \
  frontend/public/assets/audio/bgm-pokemart.ogg
```

## Conferir e publicar

```bash
uv run scripts/generate_placeholders.py --check   # formatos, tamanhos e nomes
docker compose up --build                          # veja em http://127.0.0.1:8080
```

Não use `--force` no `generate_placeholders.py`: ele recoloca as artes provisórias por cima das finais.

As imagens ficam até 7 dias no cache de quem já visitou o site. Depois de trocar artes com o site no ar, limpe também o
cache da Cloudflare (veja [DEPLOY.md](DEPLOY.md)).
