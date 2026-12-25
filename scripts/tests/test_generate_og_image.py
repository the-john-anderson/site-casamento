# Copyright 2026 John e Laila
"""Testes da imagem de prévia do WhatsApp e do modo --check."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING

import pytest
from PIL import Image

import generate_og_image as og

if TYPE_CHECKING:
    from pathlib import Path

GROOM = "#123456"
BRIDE = "#fedcba"
HEAD = 4


def frame(letter: str, empty_rows: int) -> list[str]:
    """Quadro de 32x48 com um bloco de uma cor só."""
    return ["." * 32 if row < empty_rows else "." * 10 + letter * 12 + "." * 10 for row in range(48)]


@pytest.fixture
def couple(tmp_path: Path) -> Path:
    """Sprites de mentira, com cores que não existem no resto da cena."""
    path = tmp_path / "couple.json"
    sprites = {
        "palette": {"j": GROOM, "l": BRIDE},
        "john": {"hold": frame("j", 0)},
        "laila": {"hold": frame("l", HEAD)},
    }
    _ = path.write_text(json.dumps(sprites), encoding="utf-8")
    return path


@pytest.fixture
def published(tmp_path: Path, couple: Path) -> Path:
    """Imagem recém-desenhada."""
    path = tmp_path / "og-image.png"
    assert og.main(["--output", str(path), "--couple", str(couple)]) == 0
    return path


def test_image_is_light_and_has_the_size_whatsapp_expects(published: Path) -> None:
    """A prévia é um PNG de 1200x630, bem abaixo dos 300 kB que o WhatsApp tolera."""
    with Image.open(published) as image:
        assert (image.format, image.size) == ("PNG", (1200, 630))
    assert published.stat().st_size < 100_000


def test_drawing_is_deterministic(published: Path, couple: Path, tmp_path: Path) -> None:
    """Duas execuções dão os mesmos bytes."""
    again = tmp_path / "again.png"
    assert og.main(["--output", str(again), "--couple", str(couple)]) == 0
    assert again.read_bytes() == published.read_bytes()


def test_couple_stands_side_by_side_inside_the_square_crop(published: Path) -> None:
    """John fica à esquerda e mais alto, Laila à direita, e o corte quadrado do WhatsApp não pega nenhum dos dois."""
    with Image.open(published) as image:
        small = image.convert("RGB").resize(og.GRID, Image.Resampling.NEAREST)
    places = {
        color: [(x, y) for x in range(og.GRID[0]) for y in range(og.GRID[1]) if small.getpixel((x, y)) == og.rgb(color)]
        for color in (GROOM, BRIDE)
    }
    groom, bride = places[GROOM], places[BRIDE]
    assert max(x for x, _ in groom) < og.CENTER <= min(x for x, _ in bride)
    assert min(y for _, y in bride) - min(y for _, y in groom) == HEAD
    assert max(y for _, y in groom) == max(y for _, y in bride) == og.FEET
    square = range((og.GRID[0] - og.GRID[1]) // 2, (og.GRID[0] + og.GRID[1]) // 2)
    assert all(x in square for x, _ in groom + bride)


def test_check_accepts_a_current_image(published: Path, couple: Path) -> None:
    """O --check passa e não regrava o arquivo."""
    before = published.stat().st_mtime_ns
    assert og.main(["--check", "--output", str(published), "--couple", str(couple)]) == 0
    assert published.stat().st_mtime_ns == before


def test_check_rejects_an_image_that_no_longer_matches_the_couple(
    published: Path, couple: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Mudou a arte dos noivos e ninguém redesenhou a prévia: o CI acusa e diz o que rodar."""
    _ = couple.write_text(couple.read_text(encoding="utf-8").replace(GROOM, "#654321"), encoding="utf-8")
    assert og.main(["--check", "--output", str(published), "--couple", str(couple)]) == 1
    assert "uv run scripts/generate_og_image.py" in capsys.readouterr().err


@pytest.mark.parametrize("wrong", [((600, 315), "PNG", "600x315"), ((1200, 630), "JPEG", "JPEG de 1200x630")])
def test_check_rejects_the_wrong_format(
    published: Path, couple: Path, capsys: pytest.CaptureFixture[str], wrong: tuple[tuple[int, int], str, str]
) -> None:
    """Outra medida ou outro formato não serve."""
    size, image_format, message = wrong
    Image.new("RGB", size).save(published, image_format)
    assert og.main(["--check", "--output", str(published), "--couple", str(couple)]) == 1
    assert message in capsys.readouterr().err


def test_check_rejects_missing_and_broken_files(
    published: Path, couple: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Arquivo ausente ou corrompido vira erro legível."""
    _ = published.write_bytes(b"nada")
    assert og.main(["--check", "--output", str(published), "--couple", str(couple)]) == 1
    assert "imagem inválida" in capsys.readouterr().err
    published.unlink()
    assert og.main(["--check", "--output", str(published), "--couple", str(couple)]) == 1
    assert "arquivo ausente" in capsys.readouterr().err


@pytest.mark.parametrize("content", [None, "isto não é json"])
def test_unreadable_couple_is_a_clear_error(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], content: str | None
) -> None:
    """Sem os sprites dos noivos não há prévia."""
    path = tmp_path / "noivos.json"
    if content is not None:
        _ = path.write_text(content, encoding="utf-8")
    assert og.main(["--output", str(tmp_path / "og.png"), "--couple", str(path)]) == 1
    assert "sprites dos noivos" in capsys.readouterr().err
    assert not (tmp_path / "og.png").exists()


def test_published_image_matches_the_couple_of_the_site() -> None:
    """A prévia versionada é a que o script desenha com os noivos do site."""
    assert og.main(["--check"]) == 0
