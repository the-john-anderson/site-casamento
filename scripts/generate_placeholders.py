# Copyright 2026 John e Laila
# /// script
# requires-python = ">=3.13"
# dependencies = ["pillow==13.0.0"]
# ///
"""Gera os assets provisórios do site: NÃO são a arte final, que virá do Gemini.

    uv run scripts/generate_placeholders.py           # cria o que falta (precisa de ffmpeg para o áudio)
    uv run scripts/generate_placeholders.py --force   # recria tudo, inclusive por cima da arte final
    uv run scripts/generate_placeholders.py --check   # só confere os assets presentes (CI, sem ffmpeg)

A saída é determinística: rodar duas vezes na mesma máquina gera os mesmos bytes. Outra versão do libwebp ou do
libvorbis pode comprimir diferente, por isso o --check confere formato e dimensões, não bytes. Sem --force, um
arquivo existente que difere do placeholder é tratado como arte final e fica como está.
"""

from __future__ import annotations

import argparse
import io
import sys
import tempfile
import wave
from array import array
from pathlib import Path
from typing import NamedTuple

from PIL import Image, ImageChops, ImageColor, ImageDraw

# "uv run scripts/x.py" põe o diretório do script no sys.path.
from pixel_postprocess import (
    ASSETS_DIR,
    CATALOG_PATH,
    DEFAULT_FRAMES,
    FRAME_HEIGHT,
    FRAME_WIDTH,
    MANIFEST_NAME,
    SPRITE_SIZE,
    CatalogItem,
    MediaError,
    find_tool,
    frame_name,
    image_problem,
    load_catalog,
    manifest_bytes,
    run_tool,
    say,
    scroll_world_problems,
)

type Rect = tuple[str, int, int, int, int]
type Color = tuple[int, int, int]

GRID = (240, 135)
CENTER = 120
HORIZON = 88
FEET = 112
FRAMES_PER_ACT = DEFAULT_FRAMES // 3

OG_SIZE = (1200, 630)
OG_GRID = (240, 126)

SPRITE_GRID = 32
OUTLINE = "#2b2438"

AUDIO_NAME = "bgm-pokemart.ogg"
AUDIO_MAX_BYTES = 2_000_000
SAMPLE_RATE = 22_050
BEAT_SAMPLES = SAMPLE_RATE * 60 // 96
BEATS = 48

TINY_FONT = {
    "A": ("010", "101", "111", "101", "101"),
    "C": ("011", "100", "100", "100", "011"),
    "D": ("110", "101", "101", "101", "110"),
    "E": ("111", "100", "110", "100", "111"),
    "H": ("101", "101", "111", "101", "101"),
    "L": ("100", "100", "100", "100", "111"),
    "O": ("111", "101", "101", "101", "111"),
    "P": ("110", "101", "110", "100", "100"),
    "R": ("110", "101", "110", "101", "101"),
}
FONT = {
    " ": ("00000",) * 7,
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

# Cores do céu (topo, meio, horizonte) no início de cada ato e no fim do último.
SKY_KEYS = (
    ("#7ec8e8", "#a8dcf0", "#d8f0f0"),
    ("#f0a878", "#f8c898", "#fce4b8"),
    ("#584888", "#a070a0", "#f0a8a8"),
    ("#282858", "#504080", "#a06898"),
)

ICONS: dict[str, tuple[Rect, ...]] = {
    "sofa-soneca": (
        ("#d8504c", 6, 9, 25, 18),
        ("#ec7468", 7, 10, 15, 16),
        ("#ec7468", 17, 10, 24, 16),
        ("#f49484", 6, 17, 25, 21),
        ("#b03844", 3, 14, 6, 24),
        ("#b03844", 25, 14, 28, 24),
        ("#b03844", 6, 22, 25, 24),
        ("#785038", 5, 25, 7, 27),
        ("#785038", 24, 25, 26, 27),
    ),
    "tv-tela-gigante": (
        ("#404058", 2, 6, 29, 23),
        ("#4890d0", 4, 8, 27, 21),
        ("#88c8f0", 5, 9, 12, 10),
        ("#88c8f0", 5, 11, 8, 13),
        ("#f0d060", 18, 13, 23, 18),
        ("#606078", 13, 24, 18, 25),
        ("#404058", 8, 26, 23, 27),
    ),
    "panela-de-pressao": (
        ("#a8b0c0", 7, 13, 24, 26),
        ("#d0d8e0", 9, 14, 11, 25),
        ("#7880a0", 6, 10, 25, 13),
        ("#404058", 14, 7, 17, 9),
        ("#d8504c", 15, 5, 16, 6),
        ("#404058", 2, 15, 6, 17),
        ("#404058", 25, 15, 29, 17),
        ("#e8f0f8", 20, 3, 22, 5),
        ("#e8f0f8", 23, 1, 24, 2),
    ),
    "air-fryer": (
        ("#505070", 8, 4, 23, 27),
        ("#686890", 10, 3, 21, 14),
        ("#f0a040", 14, 6, 17, 9),
        ("#f8e0a0", 15, 7, 15, 7),
        ("#303048", 8, 15, 23, 16),
        ("#404060", 10, 18, 21, 26),
        ("#c0c8d8", 14, 18, 17, 23),
    ),
    "kit-ifood": (
        ("#c07838", 5, 5, 26, 9),
        ("#f8d058", 7, 10, 24, 12),
        ("#f8d058", 9, 13, 22, 15),
        ("#f8d058", 11, 16, 20, 18),
        ("#f8d058", 13, 19, 18, 22),
        ("#f8d058", 15, 23, 16, 26),
        ("#d8504c", 10, 10, 13, 13),
        ("#d8504c", 18, 11, 21, 14),
        ("#d8504c", 14, 16, 17, 19),
    ),
    "colchao-da-paz": (
        ("#88b8e0", 2, 17, 29, 23),
        ("#f0f4f8", 2, 13, 29, 17),
        ("#f8e0e8", 4, 9, 13, 13),
        ("#f8e0e8", 18, 9, 27, 13),
        ("#6890c0", 2, 20, 29, 20),
        ("#785038", 4, 24, 6, 27),
        ("#785038", 25, 24, 27, 27),
    ),
    "coberta-dupla": (
        ("#9068c0", 5, 7, 26, 13),
        ("#f0a8c0", 4, 14, 27, 20),
        ("#9068c0", 5, 21, 26, 27),
        ("#c8a0e8", 5, 9, 26, 10),
        ("#f8d0e0", 4, 16, 27, 17),
        ("#c8a0e8", 5, 23, 26, 24),
        ("#704898", 5, 7, 7, 13),
        ("#704898", 5, 21, 7, 27),
    ),
    "protetor-auricular": (
        ("#f09040", 6, 8, 13, 20),
        ("#f09040", 7, 6, 12, 7),
        ("#f8b878", 7, 8, 8, 18),
        ("#c86828", 7, 21, 12, 25),
        ("#f09040", 18, 12, 25, 24),
        ("#f09040", 19, 10, 24, 11),
        ("#f8b878", 19, 12, 20, 22),
        ("#c86828", 19, 25, 24, 28),
    ),
    "cadeira-gamer": (
        ("#383850", 10, 2, 21, 17),
        ("#d8504c", 10, 4, 11, 16),
        ("#d8504c", 20, 4, 21, 16),
        ("#585878", 13, 3, 18, 6),
        ("#383850", 7, 17, 24, 20),
        ("#606080", 5, 13, 8, 16),
        ("#606080", 23, 13, 26, 16),
        ("#a8b0c0", 15, 21, 16, 25),
        ("#585878", 7, 26, 24, 27),
        ("#383850", 7, 28, 9, 29),
        ("#383850", 22, 28, 24, 29),
    ),
    "teclado-barulhento": (
        ("#484868", 2, 10, 29, 24),
        *(("#d8e0e8", left, top, left + 2, top + 2) for top in (12, 16) for left in range(4, 27, 4)),
        ("#d8504c", 4, 12, 6, 14),
        ("#58b070", 24, 16, 26, 18),
        ("#d8e0e8", 4, 20, 8, 22),
        ("#f0c050", 10, 20, 21, 22),
        ("#d8e0e8", 23, 20, 26, 22),
    ),
    "robo-aspirador": (
        ("#687088", 8, 9, 23, 24),
        ("#687088", 5, 12, 26, 21),
        ("#98a0b8", 9, 10, 22, 17),
        ("#404058", 5, 20, 26, 22),
        ("#303048", 11, 12, 13, 15),
        ("#303048", 18, 12, 20, 15),
        ("#58d088", 15, 18, 16, 18),
        ("#303048", 7, 25, 10, 26),
        ("#303048", 21, 25, 24, 26),
    ),
    "lava-loucas": (
        ("#d0d8e0", 5, 3, 26, 28),
        ("#98a8b8", 5, 3, 26, 8),
        ("#58d088", 7, 5, 9, 6),
        ("#404058", 18, 5, 24, 6),
        ("#4890d0", 8, 12, 23, 25),
        ("#f0f8f8", 10, 15, 12, 23),
        ("#f0f8f8", 14, 15, 16, 23),
        ("#f0f8f8", 18, 15, 20, 23),
        ("#a8dcf0", 9, 13, 11, 13),
    ),
    "jantar-romantico": (
        ("#f0f4f8", 7, 20, 24, 25),
        ("#f0f4f8", 5, 21, 26, 24),
        ("#c0c8d8", 9, 21, 22, 23),
        ("#f08860", 14, 18, 17, 21),
        ("#58b070", 16, 16, 17, 17),
        ("#b03860", 21, 6, 27, 10),
        ("#e8f0f8", 21, 4, 27, 5),
        ("#c0c8d8", 24, 11, 24, 17),
        ("#c0c8d8", 22, 18, 26, 18),
        ("#a8b0c0", 3, 6, 3, 18),
        ("#a8b0c0", 6, 6, 6, 11),
        ("#a8b0c0", 3, 11, 6, 12),
    ),
    "passagem-aventura": (
        ("#f8ecc8", 2, 9, 29, 23),
        ("#4890d0", 2, 9, 29, 11),
        ("#c8b088", 22, 13, 22, 14),
        ("#c8b088", 22, 17, 22, 18),
        ("#c8b088", 22, 21, 22, 22),
        ("#d8504c", 5, 16, 18, 17),
        ("#d8504c", 11, 13, 13, 20),
        ("#d8504c", 5, 14, 6, 17),
        ("#a89068", 24, 14, 27, 14),
        ("#a89068", 24, 17, 27, 17),
        ("#a89068", 24, 20, 27, 20),
    ),
    "ima-de-geladeira": (
        ("#d8504c", 6, 7, 25, 13),
        ("#d8504c", 8, 5, 23, 6),
        ("#d8504c", 6, 13, 12, 22),
        ("#d8504c", 19, 13, 25, 22),
        ("#f49484", 8, 7, 9, 21),
        ("#d0d8e0", 6, 22, 12, 27),
        ("#d0d8e0", 19, 22, 25, 27),
    ),
}
# Item novo no catálogo, ainda sem ícone próprio: usa o da categoria com outras cores.
CATEGORY_ICONS = {
    "sala": "sofa-soneca",
    "cozinha": "panela-de-pressao",
    "quarto": "colchao-da-paz",
    "office": "teclado-barulhento",
    "faxina": "robo-aspirador",
    "lua-de-mel": "passagem-aventura",
}

# Frequências em Hz; cada compasso tem 4 tempos: Fá, Ré menor, Si bemol, Dó.
CHORDS = {
    "F": (87.31, 174.61, 220.00, 261.63),
    "Dm": (73.42, 146.83, 174.61, 220.00),
    "Bb": (58.27, 146.83, 174.61, 233.08),
    "C": (65.41, 164.81, 196.00, 261.63),
}
PROGRESSION = ("F", "Dm", "Bb", "C", "F", "Dm", "Bb", "C", "Bb", "C", "Dm", "C")
C5, D5, F5, G5, A5, C6 = 523.25, 587.33, 698.46, 783.99, 880.00, 1046.50
# (tempo inicial, duração em tempos, frequência)
MELODY = (
    (0, 1.5, A5), (1.5, 0.5, G5), (2, 2, F5),
    (4, 1, D5), (5, 1, F5), (6, 2, A5),
    (8, 1.5, G5), (9.5, 0.5, F5), (10, 2, D5),
    (12, 3, C5),
    (16, 1.5, A5), (17.5, 0.5, C6), (18, 2, A5),
    (20, 1, F5), (21, 1, G5), (22, 2, A5),
    (24, 1, G5), (25, 1, F5), (26, 2, D5),
    (28, 1, F5), (29, 2.5, G5),
    (32, 2, D5), (34, 2, F5),
    (36, 2, G5), (38, 2, C6),
    (40, 2, A5), (42, 1, G5), (43, 1, F5),
    (44, 3, G5),
)  # fmt: skip


def blend(start: str, end: str, position: float) -> Color:
    """Interpola duas cores."""
    first, last = ImageColor.getrgb(start), ImageColor.getrgb(end)
    red, green, blue = (round(a + (b - a) * position) for a, b in zip(first[:3], last[:3], strict=True))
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


def draw_text(draw: ImageDraw.ImageDraw, center_top: tuple[int, int], text: str, color: str, scale: int = 1) -> None:
    """Escreve com a fonte de pixels embutida, centralizado na horizontal."""
    advance = 6 * scale
    left = center_top[0] - (advance * len(text) - scale) // 2
    for position, letter in enumerate(text):
        glyph = FONT[letter]
        # Letras acentuadas são mais altas: o acento sobe e a base continua alinhada.
        top = center_top[1] - (len(glyph) - len(FONT[" "])) * scale
        draw_bitmap(draw, (left + position * advance, top), glyph, color, scale)


def draw_placeholder_tag(draw: ImageDraw.ImageDraw, top: int) -> None:
    """Marca a imagem como provisória, dentro da zona segura central."""
    draw.rectangle((CENTER - 24, top, CENTER + 23, top + 8), fill=OUTLINE)
    for position, letter in enumerate("PLACEHOLDER"):
        draw_bitmap(draw, (CENTER - 21 + position * 4, top + 2), TINY_FONT[letter], "#f8f0d8")


class Pose(NamedTuple):
    """Pose de um boneco; `kneel` vai de 0 (em pé) a 6 (ajoelhado)."""

    step: int = 0
    kneel: int = 0
    veil: bool = False


def draw_figure(draw: ImageDraw.ImageDraw, center: int, colors: tuple[str, str], pose: Pose) -> None:
    """Boneco neutro em blocos, sem rosto."""
    body, legs = colors
    top = FEET - 27 + pose.kneel
    if pose.veil:
        draw.rectangle((center - 6, top - 1, center + 5, top + 17), fill="#f8f4f0")
    draw.rectangle((center - 4, top, center + 3, top + 7), fill="#d8b898")
    draw.rectangle((center - 5, top - 2, center + 4, top + 1), fill=legs)
    draw.rectangle((center - 5, top + 8, center + 4, top + 18), fill=body)
    draw.rectangle((center - 7, top + 9, center - 6, top + 15), fill=body)
    draw.rectangle((center + 5, top + 9, center + 6, top + 15), fill=body)
    draw.rectangle((center - 4, top + 19, center - 2, FEET - pose.step % 2), fill=legs)
    draw.rectangle((center + 1, top + 19, center + 3, FEET - (pose.step + 1) % 2 * min(pose.step, 1)), fill=legs)
    if pose.kneel:
        draw.rectangle((center - 4, FEET - 2, center + 6, FEET), fill=legs)


def draw_landscape(draw: ImageDraw.ImageDraw, act: int, position: float, index: int) -> None:
    """Céu em faixas, sol, nuvens, colinas e chão, com mudança gradual ao longo dos atos."""
    band = HORIZON // 3 + 1
    for row, (start, end) in enumerate(zip(SKY_KEYS[act], SKY_KEYS[act + 1], strict=True)):
        draw.rectangle((0, row * band, GRID[0], (row + 1) * band), fill=blend(start, end, position))
    sun = 22 + index * 3 // 4
    draw.rectangle((sun + 146, sun, sun + 157, sun + 11), fill="#f8e8a0")
    draw.rectangle((sun + 148, sun - 2, sun + 155, sun + 13), fill="#f8e8a0")
    for left, top, speed in ((20, 16, 2), (96, 28, 3), (190, 12, 4)):
        cloud = (left + index // speed) % (GRID[0] + 30) - 30
        draw.rectangle((cloud, top + 3, cloud + 27, top + 7), fill="#f4f0f4")
        draw.rectangle((cloud + 6, top, cloud + 18, top + 3), fill="#f4f0f4")
    for left, width, height in ((-20, 90, 22), (60, 70, 14), (150, 110, 26)):
        for step in range(height // 2):
            inset = step * step // 3
            draw.rectangle(
                (left + inset, HORIZON - step * 2, left + width - inset, HORIZON - step * 2 + 1), fill="#5a9080"
            )
    draw.rectangle((0, HORIZON, *GRID), fill="#78b068")
    for row in range(3):
        draw.rectangle((0, HORIZON + row * 16 + 6, GRID[0], HORIZON + row * 16 + 8), fill="#6ca45e")
    draw.rectangle((0, FEET - 3, GRID[0], FEET + 5), fill="#d8c090")


def draw_altar(draw: ImageDraw.ImageDraw, step: int) -> None:
    """Arco com flores que acendem uma a uma."""
    draw.rectangle((CENTER - 30, FEET - 1, CENTER + 29, FEET + 3), fill="#e8e0e8")
    for left in (CENTER - 29, CENTER + 24):
        draw.rectangle((left, FEET - 52, left + 4, FEET - 2), fill="#f0e8e0")
    draw.rectangle((CENTER - 29, FEET - 56, CENTER + 28, FEET - 52), fill="#f0e8e0")
    for flower in range(min(step // 2 + 1, 10)):
        left = CENTER - 29 + flower * 6
        draw.rectangle((left, FEET - 59, left + 4, FEET - 54), fill=("#f0a0b8", "#f8d880")[flower % 2])


def draw_frame(index: int) -> Image.Image:
    """Desenha um frame na grade de 240x135."""
    act, step = divmod(index, FRAMES_PER_ACT)
    position = step / (FRAMES_PER_ACT - 1)
    image = Image.new("RGB", GRID)
    draw = ImageDraw.Draw(image)
    draw_landscape(draw, act, position, index)
    first, second = ("#6878a0", "#404860"), ("#c89878", "#785848")
    if act == 0:
        gap = round(70 - 60 * position)
        walking = step // 2 + 1 if step < FRAMES_PER_ACT - 1 else 0
        draw_figure(draw, CENTER - gap, first, Pose(step=walking))
        draw_figure(draw, CENTER + gap, second, Pose(step=walking))
    elif act == 1:
        draw_figure(draw, CENTER - 10, first, Pose(kneel=min(step // 2, 6)))
        draw_figure(draw, CENTER + 10, second, Pose())
        rise = max(step - 8, 0)
        if rise:
            scale = 1 + rise // 6
            corner = (CENTER - 7 * scale // 2, FEET - 34 - rise - 6 * scale // 2)
            draw_bitmap(draw, corner, HEART, "#e85870", scale)
    else:
        draw_altar(draw, step)
        draw_figure(draw, CENTER - 10, first, Pose())
        draw_figure(draw, CENTER + 10, second, Pose(veil=True))
        for petal in range(24):
            left, top = petal * 53 % 140 + 50, (petal * 37 + step * 3) % (FEET + 10)
            if top < step * 5:
                draw.rectangle((left, top, left + 1, top + 1), fill=("#f8c0d0", "#f8e8a0")[petal % 2])
    draw_placeholder_tag(draw, GRID[1] - 13)
    return image


def webp_bytes(image: Image.Image) -> bytes:
    """Codifica em WebP sem perdas."""
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", lossless=True, quality=100, method=4)
    return buffer.getvalue()


def render_scroll_world() -> dict[str, bytes]:
    """Gera os 72 frames e o manifesto."""
    files = {
        frame_name(index): webp_bytes(draw_frame(index).resize((FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.NEAREST))
        for index in range(DEFAULT_FRAMES)
    }
    return files | {MANIFEST_NAME: manifest_bytes(DEFAULT_FRAMES)}


def draw_sprite(item: CatalogItem, position: int) -> Image.Image:
    """Desenha o ícone de um item em 32x32, com contorno e a marca "P" de provisório."""
    stem = Path(item["sprite"]).stem
    category_icon = CATEGORY_ICONS.get(item["category_id"], "ima-de-geladeira")
    icon = Image.new("RGBA", (SPRITE_GRID, SPRITE_GRID))
    draw = ImageDraw.Draw(icon)
    for color, *box in ICONS.get(stem, ICONS[category_icon]):
        draw.rectangle(box, fill=color)
    if stem not in ICONS:
        red, green, blue, alpha = icon.split()
        channels = (red, green, blue)
        shift = position % 2 + 1
        icon = Image.merge("RGBA", (*channels[shift:], *channels[:shift], alpha))
    alpha = icon.getchannel("A")
    halo = alpha
    for offset in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        moved = Image.new("L", alpha.size)
        moved.paste(alpha, offset)
        halo = ImageChops.lighter(halo, moved)
    sprite = Image.new("RGBA", icon.size)
    sprite.paste(OUTLINE, (0, 0), halo)
    sprite.alpha_composite(icon)
    tag = ImageDraw.Draw(sprite)
    tag.rectangle((27, 25, 31, 31), fill="#e040a0")
    draw_bitmap(tag, (28, 26), TINY_FONT["P"], "#ffffff")
    return sprite


def render_sprites(items: list[CatalogItem]) -> dict[str, bytes]:
    """Gera um sprite por item do catálogo."""
    return {
        item["sprite"]: webp_bytes(
            draw_sprite(item, position).resize((SPRITE_SIZE, SPRITE_SIZE), Image.Resampling.NEAREST)
        )
        for position, item in enumerate(items)
    }


def render_og_image() -> bytes:
    """Gera a imagem de prévia para o WhatsApp."""
    scene = draw_frame(DEFAULT_FRAMES - 1).crop((0, GRID[1] - OG_GRID[1], *GRID))
    draw = ImageDraw.Draw(scene)
    draw.rectangle((12, 8, OG_GRID[0] - 13, 43), fill=OUTLINE)
    draw.rectangle((14, 10, OG_GRID[0] - 15, 41), fill="#f8f0d8")
    draw_text(draw, (CENTER, 13), "JOHN & LAILA", "#b03860", 2)
    draw_text(draw, (CENTER, 31), "29 DE MAIO DE 2027", OUTLINE)
    draw.rectangle((48, 96, 191, 110), fill="#f8f0d8")
    draw_text(draw, (CENTER, 101), "POKÉ MART DE CASAMENTO", "#404860")
    buffer = io.BytesIO()
    scene.resize(OG_SIZE, Image.Resampling.NEAREST).quantize(64, dither=Image.Dither.NONE).save(
        buffer, "PNG", optimize=True
    )
    return buffer.getvalue()


def add_note(mix: list[float], start: float, beats: float, frequency: float, volume: float) -> None:
    """Soma uma onda triangular com ataque suave; o que passa do fim volta ao começo, para emendar o loop."""
    first = round(start * BEAT_SAMPLES)
    held = round(beats * BEAT_SAMPLES)
    attack, release = SAMPLE_RATE // 50, SAMPLE_RATE // 3
    period = SAMPLE_RATE / frequency
    for offset in range(held + release):
        phase = offset / period % 1
        envelope = min(offset / attack, 1.0) * (1 - 0.6 * min(offset / held, 1.0))
        if offset > held:
            envelope *= (1 - (offset - held) / release) ** 2
        mix[(first + offset) % len(mix)] += (4 * abs(phase - 0.5) - 1) * envelope * volume


def compose_loop() -> bytes:
    """Compõe a melodia original e devolve PCM mono de 16 bits."""
    mix = [0.0] * (BEATS * BEAT_SAMPLES)
    for bar, name in enumerate(PROGRESSION):
        bass, *chord = CHORDS[name]
        add_note(mix, bar * 4, 3, bass, 0.20)
        for step in range(8):
            note = chord[(0, 1, 2, 1)[step % 4]]
            add_note(mix, bar * 4 + step / 2, 0.4, note, 0.09)
    for start, beats, frequency in MELODY:
        add_note(mix, start, beats * 0.9, frequency, 0.13)
    return array("h", (round(sample * 20_000) for sample in mix)).tobytes()


def render_audio() -> bytes:
    """Sintetiza a trilha e a codifica em Ogg Vorbis sem metadados variáveis."""
    with tempfile.TemporaryDirectory(prefix="pokemart-bgm-") as temporary:
        source, target = Path(temporary) / "bgm.wav", Path(temporary) / AUDIO_NAME
        with wave.open(str(source), "wb") as output:
            output.setnchannels(1)
            output.setsampwidth(2)
            output.setframerate(SAMPLE_RATE)
            output.writeframes(compose_loop())
        command = [find_tool("ffmpeg"), "-nostdin", "-v", "error", "-i", str(source), "-map_metadata", "-1"]
        command += ["-c:a", "libvorbis", "-q:a", "1", "-flags:a", "+bitexact", "-fflags", "+bitexact", str(target)]
        _ = run_tool(command, "Falha ao codificar a trilha")
        return target.read_bytes()


def write_group(directory: Path, files: dict[str, bytes], *, force: bool, all_or_nothing: bool = False) -> None:
    """Grava os arquivos que faltam e preserva os que não são placeholders."""
    directory.mkdir(parents=True, exist_ok=True)
    different = [
        name for name, data in files.items() if (directory / name).exists() and (directory / name).read_bytes() != data
    ]
    if all_or_nothing:
        # Frames a mais ou a menos também indicam uma sequência que não é a provisória.
        extra = [path.name for path in directory.glob("frame_*") if path.name not in files]
        if (different or extra) and not force:
            say(f"{directory.name}: mantido, porque difere do placeholder (use --force para recriar)")
            return
        for name in extra:
            (directory / name).unlink()
    for name, data in files.items():
        if name in different and not force:
            say(f"{name}: mantido, porque difere do placeholder (use --force para recriar)")
        else:
            _ = (directory / name).write_bytes(data)
    say(f"{directory.name}: {len(files)} arquivos, {sum(map(len, files.values())) / 1000:.0f} kB")


def generate(assets: Path, items: list[CatalogItem], *, force: bool) -> None:
    """Gera todos os assets provisórios."""
    audio = {AUDIO_NAME: render_audio()}
    write_group(assets / "scroll-world", render_scroll_world(), force=force, all_or_nothing=True)
    write_group(assets / "sprites", render_sprites(items), force=force)
    write_group(assets, {"og-image.png": render_og_image()}, force=force)
    write_group(assets / "audio", audio, force=force)


def sprite_problem(path: Path) -> str | None:
    """Confere formato, dimensões e transparência de um sprite."""
    problem = image_problem(path, (SPRITE_SIZE, SPRITE_SIZE), "WEBP")
    if problem is not None:
        return problem
    with Image.open(path) as image:
        alpha = image.convert("RGBA").getchannel("A").getextrema()
    if alpha[0] != 0:
        return f"{path.name}: sem fundo transparente"
    return f"{path.name}: totalmente transparente" if alpha[1] == 0 else None


def audio_problem(path: Path) -> str | None:
    """Confere a presença, o contêiner e o tamanho da trilha."""
    if not path.is_file():
        return f"{path.name}: arquivo ausente"
    if not path.read_bytes().startswith(b"OggS"):
        return f"{path.name}: não é um arquivo Ogg"
    if path.stat().st_size > AUDIO_MAX_BYTES:
        return f"{path.name}: passa de {AUDIO_MAX_BYTES // 1_000_000} MB"
    return None


def check(assets: Path, items: list[CatalogItem]) -> list[str]:
    """Lista os problemas dos assets presentes, provisórios ou finais."""
    candidates = [
        *(sprite_problem(assets / "sprites" / item["sprite"]) for item in items),
        image_problem(assets / "og-image.png", OG_SIZE, "PNG"),
        audio_problem(assets / "audio" / AUDIO_NAME),
    ]
    return [*scroll_world_problems(assets / "scroll-world"), *(text for text in candidates if text is not None)]


class Arguments(argparse.Namespace):
    """Argumentos tipados da linha de comando."""

    check: bool = False
    force: bool = False
    output: Path = ASSETS_DIR
    catalog: Path = CATALOG_PATH


def main(argv: list[str] | None = None) -> int:
    """Ponto de entrada da linha de comando."""
    parser = argparse.ArgumentParser(description="Gera ou confere os assets provisórios do site.")
    mode = parser.add_mutually_exclusive_group()
    _ = mode.add_argument("--check", action="store_true", help="só confere os assets presentes")
    _ = mode.add_argument("--force", action="store_true", help="recria mesmo por cima da arte final")
    _ = parser.add_argument("--output", type=Path, default=ASSETS_DIR, metavar="PASTA", help="pasta de assets")
    _ = parser.add_argument("--catalog", type=Path, default=CATALOG_PATH, metavar="JSON", help="catálogo de itens")
    arguments = parser.parse_args(argv, namespace=Arguments())
    try:
        items = load_catalog(arguments.catalog)["items"]
        if not arguments.check:
            generate(arguments.output, items, force=arguments.force)
        problems = check(arguments.output, items)
    except MediaError as error:
        problems = [str(error)]
    for problem in problems:
        _ = sys.stderr.write(f"Erro: {problem}\n")
    if not problems:
        say(f"Assets conferidos em {arguments.output}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
