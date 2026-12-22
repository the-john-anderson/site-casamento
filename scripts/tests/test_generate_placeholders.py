# Copyright 2026 John e Laila
"""Testes do gerador de placeholders e do modo --check."""

from __future__ import annotations

import json
import shutil
from typing import TYPE_CHECKING

import pytest
from PIL import Image

import generate_placeholders as generator
from pixel_postprocess import CATALOG_PATH, load_catalog

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

ITEMS = load_catalog()["items"]


def tree(directory: Path) -> dict[str, bytes]:
    """Lê todos os arquivos de uma árvore."""
    return {str(path.relative_to(directory)): path.read_bytes() for path in directory.rglob("*") if path.is_file()}


@pytest.fixture(scope="session")
def generated(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Gera os assets uma vez por sessão."""
    assets = tmp_path_factory.mktemp("assets")
    generator.generate(assets, ITEMS, force=False)
    return assets


@pytest.fixture
def assets(generated: Path, tmp_path: Path) -> Path:
    """Cópia descartável dos assets gerados."""
    return shutil.copytree(generated, tmp_path / "assets")


def test_generation_is_deterministic_and_complete(generated: Path, tmp_path: Path) -> None:
    """Duas execuções dão os mesmos bytes e passam no --check."""
    generator.generate(tmp_path, ITEMS, force=False)
    files = tree(generated)
    assert tree(tmp_path) == files
    assert generator.check(generated, ITEMS) == []
    assert len(files) == 72 + 1 + len(ITEMS) + 2
    assert sum(size for name, size in ((name, len(data)) for name, data in files.items()) if "frame_" in name) < 1e6


def test_manifest_is_the_agreed_one(generated: Path) -> None:
    """O manifesto é o combinado com o frontend."""
    assert json.loads((generated / "scroll-world" / "manifest.json").read_text()) == {
        "version": 1,
        "width": 960,
        "height": 540,
        "frame_count": 72,
        "pattern": "frame_{index}.webp",
        "pad": 3,
        "acts": [
            {"id": "encontro", "start": 0, "end": 23},
            {"id": "pedido", "start": 24, "end": 47},
            {"id": "altar", "start": 48, "end": 71},
        ],
    }


def test_every_catalog_item_has_its_own_icon() -> None:
    """Itens do catálogo não caem no ícone genérico da categoria."""
    assert {item["id"] for item in ITEMS} == set(generator.ICONS)
    assert len(set(generator.render_sprites(ITEMS).values())) == len(ITEMS)


def test_new_catalog_item_uses_category_icon() -> None:
    """Um item novo recebe o ícone da categoria, com cores próprias."""
    extra: list[generator.CatalogItem] = [
        {"id": "sofa-soneca", "category_id": "sala", "sprite": "sofa-soneca.webp"},
        {"id": "puff", "category_id": "sala", "sprite": "puff.webp"},
        {"id": "rede", "category_id": "categoria-nova", "sprite": "rede.webp"},
    ]
    sprites = generator.render_sprites(extra)
    assert len(set(sprites.values())) == 3


def remove_sprite(assets: Path) -> None:
    """Apaga um sprite."""
    (assets / "sprites" / ITEMS[0]["sprite"]).unlink()


def opaque_sprite(assets: Path) -> None:
    """Troca um sprite por outro sem transparência."""
    Image.new("RGB", (128, 128), "red").save(assets / "sprites" / ITEMS[0]["sprite"], "WEBP")


def small_og_image(assets: Path) -> None:
    """Troca a imagem de prévia por outra menor."""
    Image.new("RGB", (600, 315)).save(assets / "og-image.png")


def remove_middle_frame(assets: Path) -> None:
    """Abre um buraco na sequência."""
    (assets / "scroll-world" / "frame_010.webp").unlink()


def remove_last_frame(assets: Path) -> None:
    """Deixa o manifesto com um frame a mais que o diretório."""
    (assets / "scroll-world" / "frame_071.webp").unlink()


def corrupt_frame(assets: Path) -> None:
    """Trunca um frame."""
    path = assets / "scroll-world" / "frame_010.webp"
    _ = path.write_bytes(path.read_bytes()[:100])


def fake_audio(assets: Path) -> None:
    """Troca a trilha por outro formato."""
    _ = (assets / "audio" / generator.AUDIO_NAME).write_bytes(b"ID3")


@pytest.mark.parametrize(
    ("damage", "expected"),
    [
        (remove_sprite, "sofa-soneca.webp: arquivo ausente"),
        (opaque_sprite, "sofa-soneca.webp: sem fundo transparente"),
        (small_og_image, "og-image.png: 600x315, esperado 1200x630"),
        (remove_middle_frame, "numeração dos frames tem falhas"),
        (remove_last_frame, "não corresponde aos 71 frames"),
        (corrupt_frame, "frame_010.webp: imagem inválida"),
        (fake_audio, "bgm-pokemart.ogg: não é um arquivo Ogg"),
    ],
)
def test_check_detects_damage(
    damage: Callable[[Path], None], expected: str, assets: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """O --check aponta cada defeito e sai com 1."""
    damage(assets)
    assert generator.main(["--check", "--output", str(assets)]) == 1
    assert expected in capsys.readouterr().err


def test_final_art_is_kept_unless_forced(assets: Path, generated: Path) -> None:
    """Rodar o gerador de novo não apaga a arte final; --force apaga."""
    sprite = assets / "sprites" / ITEMS[0]["sprite"]
    frame = assets / "scroll-world" / "frame_000.webp"
    Image.new("RGBA", (128, 128), (1, 2, 3, 0)).save(sprite, "WEBP", lossless=True)
    Image.new("RGB", (960, 540), "blue").save(frame, "WEBP")
    _ = (assets / "scroll-world" / "frame_071.webp").rename(assets / "scroll-world" / "frame_072.webp")
    final = tree(assets)
    generator.generate(assets, ITEMS, force=False)
    assert tree(assets) == final
    generator.generate(assets, ITEMS, force=True)
    assert tree(assets) == tree(generated)


def test_repository_assets_are_valid() -> None:
    """Os assets versionados batem com o catálogo versionado."""
    assert generator.main(["--check", "--catalog", str(CATALOG_PATH)]) == 0
