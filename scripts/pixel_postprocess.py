# Copyright 2026 John e Laila
# /// script
# requires-python = ">=3.13"
# dependencies = ["pillow==13.0.0"]
# ///
"""Transforma os vídeos dos 3 atos em frames de pixel art 16-bit para o scroll-world.

Uso (precisa de ffmpeg e ffprobe no PATH):

    uv run scripts/pixel_postprocess.py --act1 encontro.mp4 --act2 pedido.mp4 --act3 altar.mp4
    uv run scripts/pixel_postprocess.py --act1 a.mp4 --act2 b.mp4 --act3 c.mp4 --frames 90 --colors 48 --dither

Também normaliza os sprites da lojinha (128x128, fundo transparente, WebP). O nome de cada arquivo de origem
deve ser o do campo "sprite" do catálogo, em .png, .webp ou .jpg:

    uv run scripts/pixel_postprocess.py --sprites pasta-com-sprites/

Os frames são gerados e validados em um diretório temporário e só então trocados: se algo falhar, os assets
antigos continuam no lugar.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import NotRequired, TypedDict, cast

from PIL import Image, ImageChops, ImageFilter, UnidentifiedImageError

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "frontend" / "public" / "assets"
CATALOG_PATH = ROOT / "backend" / "data" / "catalog.json"

FRAME_WIDTH = 960
FRAME_HEIGHT = 540
FRAME_PAD = 3
MIN_FRAMES = 60
MAX_FRAMES = 90
DEFAULT_FRAMES = 72
ACT_IDS = ("encontro", "pedido", "altar")
MANIFEST_NAME = "manifest.json"

# Larguras que dividem 960 e mantêm 16:9 com altura inteira.
GRID_WIDTHS = (160, 192, 240, 320, 480)
MIN_COLORS = 8
MAX_COLORS = 256
ASPECT_TOLERANCE = 0.01
FFMPEG_TIMEOUT_SECONDS = 600
BYTES_PER_MB = 1_000_000

SPRITE_SIZE = 128
SPRITE_SUFFIXES = frozenset({".png", ".webp", ".jpg", ".jpeg"})
OPAQUE = 255
ALPHA_CUTOFF = 128
BACKGROUND_TOLERANCE = 60

BAYER_4X4 = (0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5)
DITHER_STEP = 2


class MediaError(Exception):
    """Erro esperado, com mensagem em pt-BR para quem roda o script."""


class Act(TypedDict):
    """Intervalo de frames de um ato, com extremos inclusivos."""

    id: str
    start: int
    end: int


class Manifest(TypedDict):
    """Formato do manifest.json lido pelo scroll-world."""

    version: int
    width: int
    height: int
    frame_count: int
    pattern: str
    pad: int
    acts: list[Act]


class CatalogItem(TypedDict):
    """Campos do catálogo usados pelos scripts de mídia."""

    id: str
    category_id: str
    sprite: str


class Catalog(TypedDict):
    """Recorte do catalog.json."""

    items: list[CatalogItem]


class ProbeSideData(TypedDict):
    """Metadado extra de um stream do ffprobe."""

    rotation: NotRequired[int]


class ProbeStream(TypedDict):
    """Campos de vídeo pedidos ao ffprobe."""

    width: int
    height: int
    sample_aspect_ratio: NotRequired[str]
    nb_read_frames: NotRequired[str]
    side_data_list: NotRequired[list[ProbeSideData]]


class ProbeResult(TypedDict):
    """Saída JSON do ffprobe."""

    streams: NotRequired[list[ProbeStream]]


@dataclass(frozen=True, slots=True)
class FrameOptions:
    """Parâmetros da conversão de vídeo em frames."""

    frames: int = DEFAULT_FRAMES
    grid_width: int = 240
    colors: int = 64
    dither: bool = False
    budget_mb: float = 4.0

    @property
    def grid_size(self) -> tuple[int, int]:
        """Tamanho da grade de pixels antes do upscale."""
        return self.grid_width, self.grid_width * FRAME_HEIGHT // FRAME_WIDTH


def say(message: str) -> None:
    """Escreve uma linha na saída padrão."""
    _ = sys.stdout.write(f"{message}\n")


def frame_name(index: int) -> str:
    """Nome do arquivo de um frame."""
    return f"frame_{index:0{FRAME_PAD}d}.webp"


def split_frames(total: int) -> list[int]:
    """Divide os frames entre os atos; a sobra vai para os primeiros."""
    base, extra = divmod(total, len(ACT_IDS))
    return [base + (1 if position < extra else 0) for position in range(len(ACT_IDS))]


def build_manifest(total: int) -> Manifest:
    """Monta o manifesto para um total de frames."""
    acts: list[Act] = []
    start = 0
    for act_id, count in zip(ACT_IDS, split_frames(total), strict=True):
        acts.append({"id": act_id, "start": start, "end": start + count - 1})
        start += count
    return {
        "version": 1,
        "width": FRAME_WIDTH,
        "height": FRAME_HEIGHT,
        "frame_count": total,
        "pattern": "frame_{index}.webp",
        "pad": FRAME_PAD,
        "acts": acts,
    }


def manifest_bytes(total: int) -> bytes:
    """Serializa o manifesto de forma estável."""
    return (json.dumps(build_manifest(total), indent=2) + "\n").encode()


def save_webp(image: Image.Image, path: Path) -> None:
    """Grava WebP sem perdas: mantém a paleta exata e comprime bem áreas chapadas."""
    image.save(path, "WEBP", lossless=True, quality=100, method=4)


def load_catalog(path: Path = CATALOG_PATH) -> Catalog:
    """Lê o catálogo versionado."""
    try:
        return cast("Catalog", json.loads(path.read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError) as error:
        message = f"Não foi possível ler o catálogo {path}: {error}"
        raise MediaError(message) from error


def image_problem(path: Path, size: tuple[int, int], image_format: str) -> str | None:
    """Descreve o problema de uma imagem, ou devolve None se ela estiver certa."""
    try:
        with Image.open(path) as image:
            _ = image.load()
            if image.format != image_format:
                return f"{path.name}: formato {image.format}, esperado {image_format}"
            if image.size != size:
                return f"{path.name}: {image.width}x{image.height}, esperado {size[0]}x{size[1]}"
    except FileNotFoundError:
        return f"{path.name}: arquivo ausente"
    except (OSError, UnidentifiedImageError) as error:
        return f"{path.name}: imagem inválida ({error})"
    return None


def scroll_world_problems(directory: Path) -> list[str]:
    """Valida frames e manifesto de um diretório do scroll-world."""
    names = sorted(path.name for path in directory.glob("frame_*"))
    total = len(names)
    if not MIN_FRAMES <= total <= MAX_FRAMES:
        return [f"{directory.name}: {total} frames, esperado de {MIN_FRAMES} a {MAX_FRAMES}"]
    if names != [frame_name(index) for index in range(total)]:
        return [f"{directory.name}: a numeração dos frames tem falhas ou nomes fora do padrão"]
    problems = [
        problem
        for name in names
        if (problem := image_problem(directory / name, (FRAME_WIDTH, FRAME_HEIGHT), "WEBP")) is not None
    ]
    try:
        manifest = cast("object", json.loads((directory / MANIFEST_NAME).read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError) as error:
        return [*problems, f"{MANIFEST_NAME}: não foi possível ler ({error})"]
    if manifest != build_manifest(total):
        problems.append(f"{MANIFEST_NAME}: não corresponde aos {total} frames do diretório")
    return problems


def find_tool(name: str) -> str:
    """Localiza um executável do FFmpeg."""
    path = shutil.which(name)
    if path is None:
        message = f"{name} não encontrado no PATH. Instale o FFmpeg (https://ffmpeg.org/download.html) e tente de novo."
        raise MediaError(message)
    return path


def run_tool(command: list[str], failure: str) -> str:
    """Executa FFmpeg/ffprobe e converte falhas em MediaError."""
    try:
        result = subprocess.run(command, capture_output=True, check=True, text=True, timeout=FFMPEG_TIMEOUT_SECONDS)
    except subprocess.CalledProcessError as error:
        detail = cast("str", error.stderr).strip().splitlines()
        message = f"{failure}: {detail[-1] if detail else 'sem detalhes'}"
        raise MediaError(message) from error
    except subprocess.TimeoutExpired as error:
        message = f"{failure}: passou de {FFMPEG_TIMEOUT_SECONDS} segundos"
        raise MediaError(message) from error
    return result.stdout


def display_aspect(stream: ProbeStream) -> float:
    """Proporção exibida, considerando pixels não quadrados e rotação."""
    aspect = stream["width"] / stream["height"]
    numerator, _, denominator = stream.get("sample_aspect_ratio", "1:1").partition(":")
    if numerator.isdigit() and denominator.isdigit() and int(numerator) > 0 and int(denominator) > 0:
        aspect *= int(numerator) / int(denominator)
    rotated = any(data.get("rotation", 0) % 180 != 0 for data in stream.get("side_data_list", []))
    return 1 / aspect if rotated else aspect


def count_video_frames(video: Path) -> int:
    """Confere o vídeo e devolve quantos frames ele tem."""
    if not video.is_file():
        message = f"Vídeo não encontrado: {video}"
        raise MediaError(message)
    entries = "stream=width,height,sample_aspect_ratio,nb_read_frames:stream_side_data=rotation"
    command = [find_tool("ffprobe"), "-v", "error", "-select_streams", "v:0", "-count_frames"]
    command += ["-show_entries", entries, "-of", "json", str(video.resolve())]
    output = run_tool(command, f"Não foi possível ler o vídeo {video.name}")
    streams = cast("ProbeResult", json.loads(output)).get("streams", [])
    if not streams:
        message = f"{video.name} não tem trilha de vídeo."
        raise MediaError(message)
    stream = streams[0]
    expected = FRAME_WIDTH / FRAME_HEIGHT
    if abs(display_aspect(stream) - expected) > expected * ASPECT_TOLERANCE:
        message = (
            f"{video.name} está em {stream['width']}x{stream['height']}; o vídeo precisa ser 16:9 (ex.: 1920x1080)."
        )
        raise MediaError(message)
    frames = stream.get("nb_read_frames", "0")
    return int(frames) if frames.isdigit() else 0


def extract_frames(video: Path, count: int, options: FrameOptions, workdir: Path) -> list[Image.Image]:
    """Extrai `count` frames igualmente espaçados, do primeiro ao último, já na grade de pixels."""
    available = count_video_frames(video)
    if available < count:
        message = f"{video.name} tem só {available} frames; são necessários pelo menos {count}."
        raise MediaError(message)
    positions = [round(index * (available - 1) / (count - 1)) for index in range(count)]
    select = "+".join(f"eq(n,{position})" for position in positions)
    width, height = options.grid_size
    workdir.mkdir()
    command = [find_tool("ffmpeg"), "-nostdin", "-v", "error", "-i", str(video.resolve()), "-map", "0:v:0"]
    command += ["-vf", f"select='{select}',scale={width}:{height}:flags=area", "-fps_mode", "passthrough"]
    command += [str(workdir / "%03d.png")]
    _ = run_tool(command, f"Falha ao extrair frames de {video.name}")
    paths = sorted(workdir.glob("*.png"))
    if len(paths) != count:
        message = f"{video.name}: foram extraídos {len(paths)} frames, eram esperados {count}."
        raise MediaError(message)
    images: list[Image.Image] = []
    for path in paths:
        with Image.open(path) as image:
            images.append(image.convert("RGB"))
    return images


def to_15_bit(value: int) -> int:
    """Arredonda um canal para 5 bits, como nos consoles 16-bit, e o expande de volta para 8."""
    level = (value * 31 + 127) // 255
    return level << 3 | level >> 2


def shared_palette(images: list[Image.Image], colors: int) -> Image.Image:
    """Calcula uma paleta única para todos os frames; paletas por frame fariam a cena piscar."""
    width, height = images[0].size
    sheet = Image.new("RGB", (width, height * len(images)))
    for index, image in enumerate(images):
        sheet.paste(image, (0, index * height))
    raw = sheet.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).getpalette("RGB")
    channels = [to_15_bit(value) for value in (raw or [])[: colors * 3]]
    # Completa as 256 posições com a primeira cor para que nenhuma cor de fora da paleta seja escolhida.
    channels += channels[:3] * (MAX_COLORS - len(channels) // 3)
    palette = Image.new("P", (1, 1))
    palette.putpalette(channels)
    return palette


def bayer_pattern(size: tuple[int, int]) -> Image.Image:
    """Repete a matriz de Bayer 4x4 pela imagem toda, para dithering ordenado e estável entre frames."""
    tile = Image.new("L", (4, 4))
    tile.putdata([value * DITHER_STEP for value in BAYER_4X4])
    pattern = Image.new("L", size)
    for top in range(0, size[1], 4):
        for left in range(0, size[0], 4):
            pattern.paste(tile, (left, top))
    return Image.merge("RGB", (pattern, pattern, pattern))


def pixelate(images: list[Image.Image], options: FrameOptions) -> list[Image.Image]:
    """Aplica a paleta comum, o dithering opcional e o upscale nearest-neighbor."""
    palette = shared_palette(images, options.colors)
    pattern = bayer_pattern(options.grid_size) if options.dither else None
    result: list[Image.Image] = []
    for image in images:
        source = image if pattern is None else ImageChops.add(image, pattern, 1, -8 * DITHER_STEP)
        indexed = source.quantize(palette=palette, dither=Image.Dither.NONE)
        result.append(indexed.convert("RGB").resize((FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.NEAREST))
    return result


def ensure_replaceable(output: Path) -> None:
    """Recusa apagar um diretório que não seja do scroll-world."""
    if not output.exists():
        return
    if not output.is_dir() or output.is_symlink():
        message = f"O destino {output} existe e não é um diretório comum."
        raise MediaError(message)
    foreign = [
        entry.name for entry in output.iterdir() if entry.name != MANIFEST_NAME and not entry.match("frame_*.webp")
    ]
    if foreign:
        message = f"O destino {output} tem arquivos que não são do scroll-world ({', '.join(sorted(foreign)[:3])})."
        raise MediaError(message)


def swap_directory(staged: Path, output: Path) -> None:
    """Troca o diretório antigo pelo novo e desfaz a troca se ela falhar no meio."""
    backup = staged.with_name("antigo")
    had_previous = output.exists()
    if had_previous:
        _ = output.rename(backup)
    try:
        _ = staged.rename(output)
    except BaseException:
        if had_previous:
            _ = backup.rename(output)
        raise


def process_videos(videos: list[Path], output: Path, options: FrameOptions) -> int:
    """Executa a conversão completa e devolve o tamanho total em bytes."""
    ensure_replaceable(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    # No mesmo diretório pai para que a troca seja um rename no mesmo sistema de arquivos.
    with tempfile.TemporaryDirectory(prefix=".scroll-world-", dir=output.parent) as temporary:
        workspace = Path(temporary)
        images: list[Image.Image] = []
        for act_id, video, count in zip(ACT_IDS, videos, split_frames(options.frames), strict=True):
            say(f"Ato {act_id}: extraindo {count} frames de {video.name}")
            images += extract_frames(video, count, options, workspace / act_id)
        staged = workspace / "novo"
        staged.mkdir()
        for index, image in enumerate(pixelate(images, options)):
            save_webp(image, staged / frame_name(index))
        _ = (staged / MANIFEST_NAME).write_bytes(manifest_bytes(options.frames))
        problems = scroll_world_problems(staged)
        if problems:
            message = "Os frames gerados não passaram na validação: " + "; ".join(problems)
            raise MediaError(message)
        size = sum(path.stat().st_size for path in staged.iterdir())
        swap_directory(staged, output)
    return size


def remove_flat_background(image: Image.Image, name: str) -> Image.Image:
    """Torna transparente a cor do fundo liso na imagem toda, inclusive num furo (a alça de uma caneca)."""
    corners = [(0, 0), (image.width - 1, 0), (0, image.height - 1), (image.width - 1, image.height - 1)]
    colors = [cast("tuple[int, int, int, int]", image.getpixel(corner)) for corner in corners]
    if any(abs(a - b) > BACKGROUND_TOLERANCE for color in colors for a, b in zip(color, colors[0], strict=True)):
        message = f"{name}: sem transparência e com fundo irregular. Use fundo transparente ou de uma cor só."
        raise MediaError(message)
    pixels = image.convert("RGB")
    mask = Image.new("L", image.size, OPAQUE)
    for color in set(colors):
        red, green, blue = ImageChops.difference(pixels, Image.new("RGB", image.size, color[:3])).split()
        distance = ImageChops.add(ImageChops.add(red, green), blue)
        away = distance.point([OPAQUE if value > BACKGROUND_TOLERANCE else 0 for value in range(256)])
        mask = ImageChops.darker(mask, away)
    # Na borda, a cor do fundo se mistura à do objeto: apara até um quarto de pixel do sprite final.
    trim = max(image.size) // SPRITE_SIZE // 4
    image.putalpha(mask.filter(ImageFilter.MinFilter(2 * trim + 1)))
    return image


def normalize_sprite(source: Path) -> Image.Image:
    """Recorta o desenho e o centraliza em 128x128 com transparência binária."""
    try:
        with Image.open(source) as opened:
            image = opened.convert("RGBA")
    except (OSError, UnidentifiedImageError) as error:
        message = f"{source.name}: imagem inválida ({error})"
        raise MediaError(message) from error
    if image.getchannel("A").getextrema() == (OPAQUE, OPAQUE):
        image = remove_flat_background(image, source.name)
    mask = image.getchannel("A").point([OPAQUE if value >= ALPHA_CUTOFF else 0 for value in range(256)])
    box = mask.getbbox()
    if box is None:
        message = f"{source.name}: a imagem está vazia."
        raise MediaError(message)
    clean = Image.new("RGBA", image.size)
    clean.paste(image, (0, 0), mask)
    clean.putalpha(mask)
    clean = clean.crop(box)
    side = max(clean.size)
    canvas = Image.new("RGBA", (side, side))
    canvas.paste(clean, ((side - clean.width) // 2, side - clean.height))
    return canvas.resize((SPRITE_SIZE, SPRITE_SIZE), Image.Resampling.NEAREST)


def process_sprites(source_dir: Path, output: Path, catalog: Catalog) -> list[str]:
    """Normaliza os sprites de uma pasta; nada é gravado se algum deles falhar."""
    if not source_dir.is_dir():
        message = f"Pasta de sprites não encontrada: {source_dir}"
        raise MediaError(message)
    sources = sorted(path for path in source_dir.iterdir() if path.suffix.lower() in SPRITE_SUFFIXES)
    if not sources:
        message = f"Nenhuma imagem .png, .webp ou .jpg em {source_dir}"
        raise MediaError(message)
    expected = {item["sprite"] for item in catalog["items"]}
    names = [f"{path.stem}.webp" for path in sources]
    unknown = sorted(set(names) - expected)
    if unknown or len(set(names)) != len(names):
        detail = f"fora do catálogo: {', '.join(unknown)}" if unknown else "há nomes repetidos com extensões diferentes"
        message = f"Nomes de sprite inválidos ({detail}). Esperados: {', '.join(sorted(expected))}"
        raise MediaError(message)
    images = [normalize_sprite(path) for path in sources]
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".sprites-", dir=output.parent) as temporary:
        for name, image in zip(names, images, strict=True):
            save_webp(image, Path(temporary) / name)
        for name in names:
            _ = (Path(temporary) / name).replace(output / name)
    return names


class Arguments(argparse.Namespace):
    """Argumentos tipados da linha de comando."""

    act1: Path | None = None
    act2: Path | None = None
    act3: Path | None = None
    sprites: Path | None = None
    output: Path | None = None
    frames: int = DEFAULT_FRAMES
    grid_width: int = 240
    colors: int = 64
    dither: bool = False
    budget_mb: float = 4.0


def parse_arguments(argv: list[str] | None) -> Arguments:
    """Lê e confere a linha de comando."""
    parser = argparse.ArgumentParser(description="Converte vídeos 16:9 e sprites nos assets em pixel art do site.")
    _ = parser.add_argument("--act1", type=Path, metavar="MP4", help="vídeo do ato 1 (encontro)")
    _ = parser.add_argument("--act2", type=Path, metavar="MP4", help="vídeo do ato 2 (pedido)")
    _ = parser.add_argument("--act3", type=Path, metavar="MP4", help="vídeo do ato 3 (altar)")
    _ = parser.add_argument("--sprites", type=Path, metavar="PASTA", help="normaliza os sprites desta pasta")
    _ = parser.add_argument("--output", type=Path, metavar="PASTA", help="destino (padrão: assets do frontend)")
    _ = parser.add_argument("--frames", type=int, default=DEFAULT_FRAMES, help="total de frames, de 60 a 90")
    _ = parser.add_argument(
        "--grid-width", type=int, choices=GRID_WIDTHS, default=240, help="largura da grade de pixels"
    )
    _ = parser.add_argument("--colors", type=int, default=64, help="cores da paleta comum, de 8 a 256")
    _ = parser.add_argument("--dither", action="store_true", help="aplica dithering ordenado (Bayer 4x4)")
    _ = parser.add_argument("--budget-mb", type=float, default=4.0, help="avisa se o total passar deste tamanho em MB")
    arguments = parser.parse_args(argv, namespace=Arguments())
    videos = (arguments.act1, arguments.act2, arguments.act3)
    if arguments.sprites is None and None in videos:
        parser.error("informe --act1, --act2 e --act3 (ou --sprites)")
    if arguments.sprites is not None and any(video is not None for video in videos):
        parser.error("use --sprites ou os três atos, não os dois juntos")
    if not MIN_FRAMES <= arguments.frames <= MAX_FRAMES:
        parser.error(f"--frames deve ficar entre {MIN_FRAMES} e {MAX_FRAMES}")
    if not MIN_COLORS <= arguments.colors <= MAX_COLORS:
        parser.error(f"--colors deve ficar entre {MIN_COLORS} e {MAX_COLORS}")
    return arguments


def run(arguments: Arguments) -> None:
    """Executa o modo escolhido."""
    if arguments.sprites is not None:
        catalog = load_catalog()
        names = process_sprites(arguments.sprites, arguments.output or ASSETS_DIR / "sprites", catalog)
        say(f"{len(names)} sprites prontos: {', '.join(names)}")
        missing = sorted({item["sprite"] for item in catalog["items"]} - set(names))
        if missing:
            say(f"Sem arquivo novo para: {', '.join(missing)}")
        return
    options = FrameOptions(
        frames=arguments.frames,
        grid_width=arguments.grid_width,
        colors=arguments.colors,
        dither=arguments.dither,
        budget_mb=arguments.budget_mb,
    )
    videos = [video for video in (arguments.act1, arguments.act2, arguments.act3) if video is not None]
    output = arguments.output or ASSETS_DIR / "scroll-world"
    size_mb = process_videos(videos, output, options) / BYTES_PER_MB
    say(f"{options.frames} frames prontos em {output} ({size_mb:.2f} MB)")
    if size_mb > options.budget_mb:
        say(
            f"AVISO: passou do limite de {options.budget_mb:.2f} MB. "
            "Tente menos --colors, --grid-width menor ou tire o --dither."
        )


def main(argv: list[str] | None = None) -> int:
    """Ponto de entrada da linha de comando."""
    try:
        run(parse_arguments(argv))
    except MediaError as error:
        _ = sys.stderr.write(f"Erro: {error}\n")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
