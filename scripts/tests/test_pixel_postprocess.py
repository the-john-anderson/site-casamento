# Copyright 2026 John e Laila
"""Testes do pipeline de vídeo e de sprites."""

from __future__ import annotations

import itertools
import json
import stat
import subprocess
from hashlib import sha256
from typing import TYPE_CHECKING, cast

import pytest
from PIL import Image, ImageDraw, ImageFilter

import pixel_postprocess as pipeline
from pixel_postprocess import FrameOptions, MediaError

if TYPE_CHECKING:
    from pathlib import Path

    from conftest import MakeVideo

COLORS = 32


def frame_colors(directory: Path) -> set[tuple[int, int, int]]:
    """Junta as cores usadas por todos os frames."""
    colors: set[tuple[int, int, int]] = set()
    for path in directory.glob("frame_*.webp"):
        with Image.open(path) as image:
            found = image.convert("RGB").getcolors(pipeline.FRAME_WIDTH * pipeline.FRAME_HEIGHT)
        assert found is not None
        colors |= {cast("tuple[int, int, int]", color) for _, color in found}
    return colors


def write_old_assets(output: Path, total: int = 90) -> dict[str, bytes]:
    """Simula uma versão anterior com mais frames."""
    output.mkdir(parents=True)
    for index in range(total):
        _ = (output / pipeline.frame_name(index)).write_bytes(b"antigo")
    _ = (output / pipeline.MANIFEST_NAME).write_bytes(b"{}")
    return snapshot(output)


def snapshot(directory: Path) -> dict[str, bytes]:
    """Fotografa o conteúdo de um diretório."""
    return {path.name: path.read_bytes() for path in directory.iterdir()}


@pytest.mark.parametrize("dither", [False, True])
def test_pipeline_generates_valid_frames_with_shared_palette(
    act_videos: list[Path], tmp_path: Path, *, dither: bool
) -> None:
    """Quantidade, dimensões, manifesto, paleta comum de 15 bits e pixels de 4x4."""
    output = tmp_path / "assets" / "scroll-world"
    options = FrameOptions(frames=61, colors=COLORS, dither=dither)
    size = pipeline.process_videos(act_videos, output, options)

    assert pipeline.scroll_world_problems(output) == []
    assert size == sum(path.stat().st_size for path in output.iterdir())
    assert json.loads((output / "manifest.json").read_text()) == {
        "version": 1,
        "width": 960,
        "height": 540,
        "frame_count": 61,
        "pattern": "frame_{index}.webp",
        "pad": 3,
        "acts": [
            {"id": "encontro", "start": 0, "end": 20},
            {"id": "pedido", "start": 21, "end": 40},
            {"id": "altar", "start": 41, "end": 60},
        ],
    }
    colors = frame_colors(output)
    assert COLORS // 2 < len(colors) <= COLORS
    assert all(channel == pipeline.to_15_bit(channel) for color in colors for channel in color)
    with Image.open(output / "frame_030.webp") as image:
        frame = image.convert("RGB")
    grid = frame.resize(options.grid_size, Image.Resampling.NEAREST)
    assert grid.resize(frame.size, Image.Resampling.NEAREST).tobytes() == frame.tobytes()
    assert stat.S_IMODE(output.stat().st_mode) & 0o500 == 0o500
    assert [path.name for path in output.parent.iterdir()] == ["scroll-world"]


def test_output_directory_is_readable_by_web_server(act_videos: list[Path], tmp_path: Path) -> None:
    """O diretório trocado não herda o modo 0700 do temporário."""
    reference = tmp_path / "referencia"
    reference.mkdir()
    output = tmp_path / "scroll-world"
    _ = pipeline.process_videos(act_videos, output, FrameOptions(frames=60, colors=COLORS))
    assert output.stat().st_mode == reference.stat().st_mode


def test_extraction_is_even_from_first_to_last_frame(make_video: MakeVideo, tmp_path: Path) -> None:
    """Num vídeo cujo brilho cresce a cada frame, o brilho extraído cresce em passos iguais."""
    video = make_video("rampa", "color=black:size=320x180:rate=24:duration=4,geq=lum='20+2*N':cb=128:cr=128")
    frames = pipeline.extract_frames(video, 20, FrameOptions(), tmp_path / "frames")
    levels = [cast("tuple[int, int, int]", frame.getpixel((120, 60)))[0] for frame in frames]
    steps = [after - before for before, after in itertools.pairwise(levels)]
    assert len(frames) == 20
    assert levels[-1] - levels[0] == pytest.approx(95 * 2 * 255 / 219, abs=4)
    assert min(steps) > 0
    assert max(steps) - min(steps) <= 5


def test_new_assets_replace_stale_frames(act_videos: list[Path], tmp_path: Path) -> None:
    """Uma sequência menor não deixa sobras da anterior."""
    output = tmp_path / "scroll-world"
    _ = write_old_assets(output)
    _ = pipeline.process_videos(act_videos, output, FrameOptions(frames=60, colors=COLORS))
    assert len(list(output.glob("frame_*"))) == 60
    assert pipeline.scroll_world_problems(output) == []


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("testsrc2=size=320x240:rate=24:duration=2", "precisa ser 16:9"),
        ("testsrc2=size=320x180:rate=24:duration=2,setsar=2", "precisa ser 16:9"),
        ("testsrc2=size=320x180:rate=5:duration=2", "tem só 10 frames"),
        ("anullsrc=duration=1", "não tem trilha de vídeo"),
    ],
    ids=["4x3", "anamorfico", "curto", "so-audio"],
)
def test_bad_video_keeps_old_assets(
    source: str, expected: str, act_videos: list[Path], make_video: MakeVideo, tmp_path: Path
) -> None:
    """Qualquer vídeo recusado deixa a versão anterior intacta e não deixa temporários."""
    output = tmp_path / "scroll-world"
    before = write_old_assets(output)
    bad = make_video(f"ruim-{sha256(source.encode()).hexdigest()[:8]}", source)
    with pytest.raises(MediaError, match=expected):
        _ = pipeline.process_videos([*act_videos[:2], bad], output, FrameOptions())
    assert snapshot(output) == before
    assert [path.name for path in tmp_path.iterdir()] == ["scroll-world"]


def test_missing_and_corrupt_videos(act_videos: list[Path], tmp_path: Path) -> None:
    """Arquivo ausente e arquivo que não é vídeo têm mensagens próprias."""
    corrupt = tmp_path / "corrompido.mp4"
    _ = corrupt.write_bytes(b"isto nao e um video")
    with pytest.raises(MediaError, match="Vídeo não encontrado"):
        _ = pipeline.process_videos([tmp_path / "nada.mp4", *act_videos[1:]], tmp_path / "saida", FrameOptions())
    with pytest.raises(MediaError, match=r"Não foi possível ler o vídeo corrompido\.mp4"):
        _ = pipeline.process_videos([corrupt, *act_videos[1:]], tmp_path / "saida", FrameOptions())


def test_missing_ffmpeg(
    act_videos: list[Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """Sem ffmpeg no PATH a linha de comando explica o que instalar e sai com 1."""
    monkeypatch.setenv("PATH", str(tmp_path))
    flags = [part for number, video in enumerate(act_videos, 1) for part in (f"--act{number}", str(video))]
    assert pipeline.main([*flags, "--output", str(tmp_path / "saida")]) == 1
    assert "não encontrado no PATH. Instale o FFmpeg" in capsys.readouterr().err


def test_invalid_result_is_never_published(
    act_videos: list[Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Se a validação final reprovar, a troca não acontece."""
    output = tmp_path / "scroll-world"
    before = write_old_assets(output)

    def empty_manifest(_total: int) -> bytes:
        return b"{}"

    monkeypatch.setattr(pipeline, "manifest_bytes", empty_manifest)
    with pytest.raises(MediaError, match="não passaram na validação"):
        _ = pipeline.process_videos(act_videos, output, FrameOptions(frames=60, colors=COLORS))
    assert snapshot(output) == before


def test_failed_swap_restores_old_directory(tmp_path: Path) -> None:
    """Falha no segundo rename devolve o diretório antigo ao lugar."""
    output = tmp_path / "scroll-world"
    before = write_old_assets(output)
    with pytest.raises(FileNotFoundError):
        pipeline.swap_directory(tmp_path / "inexistente", output)
    assert snapshot(output) == before


def test_refuses_foreign_directory(act_videos: list[Path], tmp_path: Path) -> None:
    """Um --output errado não apaga arquivos de outra pessoa."""
    _ = (tmp_path / "fotos.zip").write_bytes(b"importante")
    with pytest.raises(MediaError, match=r"fotos\.zip"):
        _ = pipeline.process_videos(act_videos, tmp_path, FrameOptions())
    assert (tmp_path / "fotos.zip").read_bytes() == b"importante"


def test_command_line_runs_as_single_file_script(act_videos: list[Path], tmp_path: Path) -> None:
    """O script roda sozinho pelo uv, com a dependência do próprio cabeçalho, e avisa sobre o tamanho."""
    flags = [part for number, video in enumerate(act_videos, 1) for part in (f"--act{number}", str(video))]
    command = [pipeline.find_tool("uv"), "run", "--script", str(pipeline.ROOT / "scripts" / "pixel_postprocess.py")]
    command += [*flags, "--frames", "60", "--budget-mb", "0.001", "--output", str(tmp_path / "saida")]
    result = subprocess.run(command, capture_output=True, text=True, check=True, timeout=120)
    assert "60 frames prontos" in result.stdout
    assert "AVISO: passou do limite" in result.stdout


@pytest.mark.parametrize(
    "arguments",
    [
        [],
        ["--act1", "a.mp4"],
        ["--sprites", "x", "--act1", "a.mp4"],
        ["--act1", "a", "--act2", "b", "--act3", "c", "--frames", "59"],
        ["--act1", "a", "--act2", "b", "--act3", "c", "--frames", "91"],
        ["--act1", "a", "--act2", "b", "--act3", "c", "--colors", "257"],
        ["--act1", "a", "--act2", "b", "--act3", "c", "--grid-width", "250"],
    ],
)
def test_rejects_bad_arguments(arguments: list[str]) -> None:
    """Combinações inválidas param antes de tocar em arquivos."""
    with pytest.raises(SystemExit) as failure:
        _ = pipeline.parse_arguments(arguments)
    assert failure.value.code == 2


def draw_source(path: Path, background: tuple[int, int, int, int]) -> None:
    """Cria um sprite de origem grande com um quadrado vermelho fora do centro."""
    image = Image.new("RGBA", (400, 300), background)
    ImageDraw.Draw(image).rectangle((50, 40, 249, 239), fill=(200, 30, 30, 255))
    image.save(path)


CATALOG: pipeline.Catalog = {
    "items": [
        {"id": "a", "category_id": "sala", "sprite": "a.webp"},
        {"id": "b", "category_id": "sala", "sprite": "b.webp"},
    ]
}


def test_sprites_are_cropped_and_transparent(tmp_path: Path) -> None:
    """Fundo transparente ou liso vira 128x128 com alfa binário e o desenho ocupando o quadro."""
    source, output = tmp_path / "origem", tmp_path / "sprites"
    source.mkdir()
    draw_source(source / "a.png", (0, 0, 0, 0))
    round_image = Image.new("RGB", (400, 300), (0, 255, 0))
    ImageDraw.Draw(round_image).ellipse((50, 40, 249, 239), fill=(30, 30, 200))
    round_image.save(source / "b.png")
    assert pipeline.process_sprites(source, output, CATALOG) == ["a.webp", "b.webp"]
    for name in ("a.webp", "b.webp"):
        assert pipeline.image_problem(output / name, (128, 128), "WEBP") is None
        with Image.open(output / name) as image:
            levels = image.convert("RGBA").getchannel("A").getcolors()
        assert levels is not None
        assert {level for _, level in levels} <= {0, 255}
    with Image.open(output / "a.webp") as image:
        assert image.convert("RGBA").getcolors() == [(128 * 128, (200, 30, 30, 255))]
    with Image.open(output / "b.webp") as image:
        rounded = image.convert("RGBA")
    assert rounded.getpixel((0, 0)) == (0, 0, 0, 0)
    assert rounded.getpixel((64, 64)) == (30, 30, 200, 255)


@pytest.mark.parametrize(("suffix", "blur"), [("png", 0), ("png", 1), ("jpg", 0)])
def test_flat_background_leaves_no_halo_nor_filled_hole(tmp_path: Path, suffix: str, blur: int) -> None:
    """O fundo visto por um furo some, e a borda borrada não vira um contorno da cor do fundo."""
    image = Image.new("RGB", (1024, 1024), (0, 255, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((162, 162, 861, 861), fill=(200, 30, 30))
    draw.ellipse((412, 412, 611, 611), fill=(0, 255, 0))
    source = tmp_path / f"a.{suffix}"
    image.filter(ImageFilter.GaussianBlur(blur)).save(source)

    sprite = pipeline.normalize_sprite(source)

    colors = sprite.getcolors(128 * 128)
    assert colors is not None
    visible = [cast("tuple[int, int, int, int]", color) for _, color in colors]
    assert [color for color in visible if color[3] > 0 and color[1] > color[0]] == []
    assert sprite.getpixel((64, 64)) == (0, 0, 0, 0)
    red = cast("tuple[int, int, int, int]", sprite.getpixel((64, 20)))
    assert red[3] == 255
    assert red[0] > 150


def test_small_flat_sprite_keeps_its_outline(tmp_path: Path) -> None:
    """Numa imagem já em 128x128, o contorno de 1 pixel não é aparado."""
    image = Image.new("RGB", (128, 128), (0, 255, 0))
    ImageDraw.Draw(image).rectangle((0, 20, 127, 127), fill=(200, 30, 30), outline=(20, 20, 20))
    image.putpixel((0, 127), (0, 255, 0))
    image.putpixel((127, 127), (0, 255, 0))
    image.save(tmp_path / "a.png")
    sprite = pipeline.normalize_sprite(tmp_path / "a.png")
    assert sprite.getpixel((64, 20)) == (20, 20, 20, 255)
    assert sprite.getpixel((64, 21)) == (200, 30, 30, 255)


def test_sprites_fail_without_writing(tmp_path: Path) -> None:
    """Nome fora do catálogo ou fundo irregular não grava nada."""
    source, output = tmp_path / "origem", tmp_path / "sprites"
    source.mkdir()
    draw_source(source / "a.png", (0, 0, 0, 0))
    draw_source(source / "sofa.png", (0, 0, 0, 0))
    with pytest.raises(MediaError, match=r"fora do catálogo: sofa\.webp"):
        _ = pipeline.process_sprites(source, output, CATALOG)
    (source / "sofa.png").unlink()
    noisy = Image.linear_gradient("L").convert("RGB")
    noisy.save(source / "b.png")
    with pytest.raises(MediaError, match="fundo irregular"):
        _ = pipeline.process_sprites(source, output, CATALOG)
    assert not output.exists()
