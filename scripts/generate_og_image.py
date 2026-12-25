# Copyright 2026 John e Laila
# /// script
# requires-python = ">=3.13"
# dependencies = ["pillow==13.0.0"]
# ///
"""Desenha a og-image.png, a prévia que aparece quando alguém cola o link do site no WhatsApp.

    uv run scripts/generate_og_image.py           # desenha e grava por cima
    uv run scripts/generate_og_image.py --check   # confere se a imagem publicada é a que este script desenha (CI)

Os noivos vêm do mesmo arquivo de pixel art que o site usa (couple-sprites.json). Mudou a arte deles lá, rode o script
de novo e faça o commit da imagem junto.
"""

from __future__ import annotations

import argparse
import io
import json
import sys
from itertools import pairwise
from pathlib import Path
from typing import TypedDict, cast

from PIL import Image, ImageColor, ImageDraw, UnidentifiedImageError

type Color = tuple[int, int, int]

ROOT = Path(__file__).resolve().parent.parent
IMAGE_PATH = ROOT / "frontend" / "public" / "assets" / "og-image.png"
COUPLE_PATH = ROOT / "frontend" / "src" / "app" / "shared" / "art" / "couple-sprites.json"

# Cada pixel da grade vira um bloco de 5x5. O WhatsApp às vezes corta a prévia num quadrado central: os noivos, os
# nomes e a data ficam nas 126 colunas do meio.
SIZE = (1200, 630)
GRID = (240, 126)
CENTER = 120
HORIZON = 84
FEET = 107

# As cores do mundo vêm de frontend/src/app/shared/art/world-palette.ts.
INK = "#1b1530"
CREAM = "#fff1d6"
CREAM_SHADE = "#e2c79b"
WINE = "#b03860"
GOLD = "#ffd23f"
GOLD_DARK = "#d99a1c"
STONE = "#ded0ae"
STONE_SHADE = "#b9a67f"
STONE_DARK = "#8d7a5f"
IRON = "#3a3f58"
LANTERN_CORE = "#fff3b8"
LANTERN = "#ffd166"
LANTERN_GLOW = "#ff9d4d"
STAR = "#fff6d5"
LEAF = "#56b34a"
LEAF_DARK = "#2f7a3a"
CARPET = "#c23a4b"
CARPET_DARK = "#8f2438"
NIGHT = "#1c1838"
PARTY = ("#ff5d6c", "#ffd23f", "#6fd3ff", "#ff93b4", "#7be08a")

# (linha, cor): o céu passa de uma à outra em pontilhado, como nos jogos de 16 bits.
SKY = ((0, "#151130"), (30, "#241c4f"), (62, "#5c3478"), (HORIZON, "#b0447f"))
BAYER = ((0, 8, 2, 10), (12, 4, 14, 6), (3, 11, 1, 9), (15, 7, 13, 5))

STARS = 40
STAR_ROWS = 56
BRIGHT_STARS = ((40, 21), (13, 38), (207, 40), (232, 21))
# Cada fogo é coluna, linha e posição em PARTY da primeira cor.
FIREWORKS = ((22, 16, 2), (55, 24, 0), (185, 18, 1), (219, 26, 4))
# Cada casa é coluna da esquerda, largura, altura das paredes e cor do telhado.
HOUSES = (
    (-6, 26, 20, "#a32a2c"),
    (22, 22, 14, "#27479a"),
    (46, 24, 22, "#256b3c"),
    (170, 24, 22, "#27479a"),
    (196, 22, 14, "#a32a2c"),
    (220, 26, 20, "#256b3c"),
)
# Raio do halo do poste e quanto da luz se mistura à cena.
HALO = ((13, 0.14), (9, 0.2), (6, 0.3))
FLAG_SPACING = 10
CONFETTI = 46
# Metade da faixa central em que não cai confete, para não tapar os noivos.
COUPLE_REACH = 34

SPACE_WIDTH = 3
GLYPH_WIDTH = 5
GLYPH_HEIGHT = 7
FONT = {
    "&": ("01100", "10010", "10100", "01000", "10101", "10010", "01101"),
    "0": ("01110", "10001", "10011", "10101", "11001", "10001", "01110"),
    "2": ("01110", "10001", "00001", "00110", "01000", "10000", "11111"),
    "7": ("11111", "00001", "00010", "00100", "01000", "01000", "01000"),
    "9": ("01110", "10001", "10001", "01111", "00001", "00010", "01100"),
    "A": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "C": ("01110", "10001", "10000", "10000", "10000", "10001", "01110"),
    "D": ("11110", "10001", "10001", "10001", "10001", "10001", "11110"),
    "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "É": ("00010", "00100", "00000", "11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "H": ("10001", "10001", "10001", "11111", "10001", "10001", "10001"),
    "I": ("11111", "00100", "00100", "00100", "00100", "00100", "11111"),
    "J": ("00111", "00010", "00010", "00010", "00010", "10010", "01100"),
    "K": ("10001", "10010", "10100", "11000", "10100", "10010", "10001"),
    "L": ("10000", "10000", "10000", "10000", "10000", "10000", "11111"),
    "M": ("10001", "11011", "10101", "10101", "10001", "10001", "10001"),
    "N": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "O": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "P": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "R": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "S": ("01111", "10000", "10000", "01110", "00001", "00001", "11110"),
    "T": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
}
HEART = ("0110110", "1111111", "1111111", "0111110", "0011100", "0001000")


class OgImageError(Exception):
    """Erro esperado, com mensagem em pt-BR para quem roda o script."""


class CoupleSprites(TypedDict):
    """Recorte do couple-sprites.json: cores por letra e quadros por pose, uma linha de texto por linha de pixels."""

    palette: dict[str, str]
    john: dict[str, list[str]]
    laila: dict[str, list[str]]


def rgb(color: str) -> Color:
    """Separa "#rrggbb" em três números."""
    red, green, blue, *_ = ImageColor.getrgb(color)
    return red, green, blue


def blend(start: str, end: str, position: float) -> Color:
    """Mistura duas cores."""
    red, green, blue = (round(a + (b - a) * position) for a, b in zip(rgb(start), rgb(end), strict=True))
    return red, green, blue


def draw_bitmap(
    draw: ImageDraw.ImageDraw, corner: tuple[int, int], rows: tuple[str, ...], color: str, scale: int = 1
) -> None:
    """Desenha uma matriz de 0 e 1."""
    for row, line in enumerate(rows):
        for column, bit in enumerate(line):
            if bit == "1":
                left, top = corner[0] + column * scale, corner[1] + row * scale
                draw.rectangle((left, top, left + scale - 1, top + scale - 1), fill=color)


def text_width(text: str) -> int:
    """Largura do texto na escala 1, sem o espaço depois da última letra."""
    return sum(SPACE_WIDTH if letter == " " else GLYPH_WIDTH + 1 for letter in text) - 1


def draw_text(draw: ImageDraw.ImageDraw, top: int, text: str, color: str, scale: int = 1) -> None:
    """Escreve centralizado, com a fonte embutida."""
    left = CENTER - text_width(text) * scale // 2
    for letter in text:
        if letter == " ":
            left += SPACE_WIDTH * scale
            continue
        glyph = FONT[letter]
        # Letra com acento é mais alta: o acento sobe e a base continua alinhada.
        draw_bitmap(draw, (left, top - (len(glyph) - GLYPH_HEIGHT) * scale), glyph, color, scale)
        left += (GLYPH_WIDTH + 1) * scale


def draw_sky(image: Image.Image) -> None:
    """Céu da noite da festa, em pontilhado."""
    for (first, start), (last, end) in pairwise(SKY):
        for row in range(first, last):
            position = (row - first) / (last - first)
            for column in range(GRID[0]):
                threshold = (BAYER[row % 4][column % 4] + 0.5) / 16
                image.putpixel((column, row), rgb(end if position > threshold else start))


def draw_stars(draw: ImageDraw.ImageDraw) -> None:
    """Estrelas e fogos."""
    for star in range(STARS):
        draw.point((star * 67 % GRID[0], star * 23 % STAR_ROWS), fill=("#a99ad8", STAR)[star % 2])
    for column, row in BRIGHT_STARS:
        draw.point(((column - 1, row), (column + 1, row), (column, row - 1), (column, row + 1)), fill="#a99ad8")
        draw.point((column, row), fill=STAR)
    for column, row, color in FIREWORKS:
        draw.rectangle((column, row, column + 1, row + 1), fill=STAR)
        for distance in (4, 7, 10):
            near = distance * 7 // 10
            for x, y in ((distance, 0), (near, near), (0, distance), (-near, near)):
                points = ((column + x, row + y), (column + 1 - x, row + 1 - y))
                draw.point(points, fill=PARTY[(color + distance // 5) % len(PARTY)])


def draw_houses(draw: ImageDraw.ImageDraw) -> None:
    """Casinhas da cidade ao fundo, já no escuro e com as janelas acesas."""
    wall, shade = blend(CREAM, NIGHT, 0.62), blend(CREAM_SHADE, NIGHT, 0.72)
    for left, width, height, roof in HOUSES:
        top, right = HORIZON - height, left + width - 1
        draw.rectangle((left, top, right, HORIZON), fill=wall)
        draw.rectangle((right - 3, top, right, HORIZON), fill=shade)
        for step in range(8):
            slope = (left - 2 + step, top - 1 - step, right + 2 - step, top - step)
            draw.rectangle(slope, fill=blend(roof, NIGHT, 0.35))
        draw.line((left - 2, top, right + 2, top), fill=INK)
        for window in range(left + 4, right - 6, 8):
            draw.rectangle((window, top + 4, window + 3, top + 8), fill=LANTERN)
            draw.point((window + 1, top + 5), fill=LANTERN_CORE)


def draw_plaza(draw: ImageDraw.ImageDraw) -> None:
    """Praça de tijolinhos com o tapete da cerimônia."""
    light, base, dark = (blend(color, NIGHT, 0.4) for color in ("#eebd82", "#d4945a", "#a5683a"))
    draw.rectangle((0, HORIZON, *GRID), fill=dark)
    for line, top in enumerate(range(HORIZON + 3, GRID[1], 5)):
        for left in range(-6 * (line % 2), GRID[0], 12):
            draw.rectangle((left, top, left + 10, top + 3), fill=base)
            draw.line((left, top, left + 10, top), fill=light)
    draw.rectangle((0, HORIZON, GRID[0], HORIZON + 1), fill=blend(STONE, NIGHT, 0.35))
    for row in range(HORIZON + 2, GRID[1]):
        half = 24 + (row - HORIZON) // 3
        draw.line((CENTER - half, row, CENTER + half - 1, row), fill=CARPET if row % 6 else CARPET_DARK)
        for edge in (CENTER - half, CENTER + half - 2):
            draw.line((edge, row, edge + 1, row), fill=GOLD_DARK)


def draw_lamp(image: Image.Image, column: int) -> None:
    """Acende um poste: o halo clareia o que está atrás, em degraus."""
    draw = ImageDraw.Draw(image)
    lamp = HORIZON - 26
    for radius, strength in HALO:
        halo = Image.new("L", GRID)
        circle = (column - radius, lamp - radius, column + radius - 1, lamp + radius - 1)
        ImageDraw.Draw(halo).ellipse(circle, fill=round(255 * strength))
        image.paste(LANTERN_GLOW, mask=halo)
    draw.rectangle((column - 1, lamp + 5, column, HORIZON + 6), fill=IRON)
    draw.rectangle((column - 3, HORIZON + 5, column + 2, HORIZON + 7), fill=INK)
    draw.rectangle((column - 3, lamp - 4, column + 2, lamp + 4), fill=INK)
    draw.rectangle((column - 2, lamp - 3, column + 1, lamp + 3), fill=LANTERN)
    draw.rectangle((column - 1, lamp - 2, column, lamp + 2), fill=LANTERN_CORE)


def draw_arch(draw: ImageDraw.ImageDraw) -> None:
    """Arco de pedra do altar, com flores."""
    top = HORIZON - 41
    for left in (CENTER - 40, CENTER + 32):
        draw.rectangle((left - 1, top + 6, left + 8, HORIZON + 8), fill=INK)
        draw.rectangle((left, top + 6, left + 7, HORIZON + 7), fill=STONE)
        draw.rectangle((left + 5, top + 6, left + 7, HORIZON + 7), fill=STONE_SHADE)
        for row in range(top + 14, HORIZON + 6, 8):
            draw.line((left, row, left + 7, row), fill=STONE_DARK)
        draw.rectangle((left - 2, HORIZON + 6, left + 9, HORIZON + 9), fill=INK)
        draw.rectangle((left - 1, HORIZON + 6, left + 8, HORIZON + 8), fill=STONE_SHADE)
    draw.rectangle((CENTER - 43, top - 1, CENTER + 42, top + 8), fill=INK)
    draw.rectangle((CENTER - 42, top, CENTER + 41, top + 7), fill=STONE)
    draw.rectangle((CENTER - 42, top + 5, CENTER + 41, top + 7), fill=STONE_SHADE)
    for position, left in enumerate(range(CENTER - 44, CENTER + 42, 5)):
        lift = position * 3 % 4
        draw.rectangle((left, top + 3 - lift, left + 4, top + 8 - lift), fill=(LEAF, LEAF_DARK)[position % 2])
        draw.rectangle((left + 1, top + 4 - lift, left + 3, top + 6 - lift), fill=("#ff93b4", "#fff6ea")[position % 2])
        draw.point((left + 2, top + 5 - lift), fill=GOLD)


def draw_bunting(draw: ImageDraw.ImageDraw) -> None:
    """Bandeirinhas dos dois lados do arco."""
    for start, end in ((-4, CENTER - 42), (CENTER + 41, GRID[0] + 3)):
        span = end - start
        for step in range(span):
            sag = 44 + step * (span - step) * 4 * 9 // (span * span)
            draw.point((start + step, sag), fill=INK)
            if step % FLAG_SPACING == FLAG_SPACING // 2:
                flag = ((start + step - 3, sag + 1), (start + step + 3, sag + 1), (start + step, sag + 7))
                draw.polygon(flag, fill=PARTY[step // FLAG_SPACING % len(PARTY)])


def draw_sign(draw: ImageDraw.ImageDraw) -> None:
    """Placa com os nomes e a data."""
    left, right, bottom = CENTER - 74, CENTER + 73, 38
    for rope in (left + 14, right - 15):
        draw.rectangle((rope, 0, rope + 1, 5), fill=GOLD_DARK)
    draw.rectangle((left, 4, right, bottom + 2), fill=INK)
    draw.rectangle((left + 2, 5, right - 2, bottom), fill=GOLD)
    draw.rectangle((left + 4, 7, right - 4, bottom - 2), fill=CREAM)
    draw.rectangle((left + 4, bottom - 3, right - 4, bottom - 2), fill=CREAM_SHADE)
    draw_text(draw, 11, "JOHN & LAILA", INK, 2)
    draw_text(draw, 10, "JOHN & LAILA", WINE, 2)
    draw_text(draw, 27, "29 DE MAIO DE 2027", INK)
    for heart in (CENTER - 64, CENTER + 57):
        draw_bitmap(draw, (heart, 27), HEART, WINE)


def draw_ribbon(draw: ImageDraw.ImageDraw) -> None:
    """Faixa com o nome da loja."""
    half = text_width("POKÉ MART DE CASAMENTO") // 2 + 6
    draw.rectangle((CENTER - half, GRID[1] - 15, CENTER + half, GRID[1] - 1), fill=INK)
    draw.line((CENTER - half + 1, GRID[1] - 14, CENTER + half - 1, GRID[1] - 14), fill=GOLD_DARK)
    draw_text(draw, GRID[1] - 9, "POKÉ MART DE CASAMENTO", LANTERN_CORE)


def draw_confetti(draw: ImageDraw.ImageDraw) -> None:
    """Confete em volta dos noivos, longe dos rostos."""
    for piece in range(CONFETTI):
        left, top = piece * 53 % GRID[0], 44 + piece * 31 % 78
        if abs(left - CENTER) > COUPLE_REACH:
            draw.rectangle((left, top, left + 1, top + piece % 2), fill=PARTY[piece % len(PARTY)])


def load_couple(path: Path) -> CoupleSprites:
    """Lê os sprites dos noivos."""
    try:
        return cast("CoupleSprites", json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError) as error:
        message = f"Não foi possível ler os sprites dos noivos em {path}: {error}"
        raise OgImageError(message) from error


def draw_couple(image: Image.Image, sprites: CoupleSprites) -> None:
    """Carimba John e Laila de mãos dadas no meio da cena."""
    colors = {letter: rgb(color) for letter, color in sprites["palette"].items()}
    for frames, left in ((sprites["john"], CENTER - 32), (sprites["laila"], CENTER)):
        rows = frames["hold"]
        for row, line in enumerate(rows):
            for column, letter in enumerate(line):
                if letter in colors:
                    image.putpixel((left + column, FEET - len(rows) + 1 + row), colors[letter])


def render(sprites: CoupleSprites) -> Image.Image:
    """Desenha a cena na grade e amplia sem borrar."""
    image = Image.new("RGB", GRID)
    draw = ImageDraw.Draw(image)
    draw_sky(image)
    draw_stars(draw)
    draw_houses(draw)
    draw_plaza(draw)
    draw_bunting(draw)
    draw_arch(draw)
    for column in (CENTER - 58, CENTER + 58):
        draw_lamp(image, column)
    draw_confetti(draw)
    draw_couple(image, sprites)
    draw_sign(draw)
    draw_ribbon(draw)
    return image.resize(SIZE, Image.Resampling.NEAREST)


def png_bytes(image: Image.Image) -> bytes:
    """Codifica em PNG com paleta: a cena tem poucas cores e o arquivo fica pequeno, sem perder nada."""
    colors = image.getcolors(256)
    buffer = io.BytesIO()
    indexed = image if colors is None else image.quantize(len(colors), dither=Image.Dither.NONE)
    indexed.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


def problem_with(path: Path, expected: Image.Image) -> str | None:
    """Compara a imagem publicada com a que este script desenha, pixel a pixel."""
    try:
        with Image.open(path) as image:
            if image.format != "PNG" or image.size != SIZE:
                return f"{path.name}: {image.format} de {image.width}x{image.height}, esperado PNG de 1200x630"
            published = image.convert("RGB")
    except FileNotFoundError:
        return f"{path.name}: arquivo ausente"
    except (OSError, UnidentifiedImageError):
        return f"{path.name}: imagem inválida"
    if published.tobytes() != expected.tobytes():
        return f"{path.name}: desatualizada. Rode: uv run scripts/generate_og_image.py"
    return None


class Arguments(argparse.Namespace):
    """Argumentos tipados da linha de comando."""

    check: bool = False
    output: Path = IMAGE_PATH
    couple: Path = COUPLE_PATH


def main(argv: list[str] | None = None) -> int:
    """Ponto de entrada da linha de comando."""
    parser = argparse.ArgumentParser(description="Desenha ou confere a imagem de prévia do site.")
    _ = parser.add_argument("--check", action="store_true", help="só confere a imagem publicada")
    _ = parser.add_argument(
        "--output", type=Path, default=IMAGE_PATH, metavar="PNG", help="imagem gravada ou conferida"
    )
    _ = parser.add_argument("--couple", type=Path, default=COUPLE_PATH, metavar="JSON", help="sprites dos noivos")
    arguments = parser.parse_args(argv, namespace=Arguments())
    try:
        image = render(load_couple(arguments.couple))
    except OgImageError as error:
        _ = sys.stderr.write(f"Erro: {error}\n")
        return 1
    if not arguments.check:
        _ = arguments.output.write_bytes(png_bytes(image))
    problem = problem_with(arguments.output, image)
    if problem is not None:
        _ = sys.stderr.write(f"Erro: {problem}\n")
        return 1
    _ = sys.stdout.write(f"{arguments.output.name}: em dia, {arguments.output.stat().st_size / 1000:.0f} kB\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
