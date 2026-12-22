# Copyright 2026 John e Laila
"""Vídeos sintéticos compartilhados pelos testes."""

from __future__ import annotations

import subprocess
from typing import TYPE_CHECKING

import pytest

from pixel_postprocess import find_tool

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

type MakeVideo = Callable[[str, str], Path]


@pytest.fixture(scope="session")
def make_video(tmp_path_factory: pytest.TempPathFactory) -> MakeVideo:
    """Cria um mp4 minúsculo a partir de um filtro lavfi."""
    directory = tmp_path_factory.mktemp("videos")

    def build(name: str, source: str) -> Path:
        target = directory / f"{name}.mp4"
        if not target.exists():
            command = [find_tool("ffmpeg"), "-nostdin", "-v", "error", "-f", "lavfi", "-i", source]
            command += ["-pix_fmt", "yuv420p", str(target)]
            _ = subprocess.run(command, check=True, timeout=60)
        return target

    return build


@pytest.fixture(scope="session")
def act_videos(make_video: MakeVideo) -> list[Path]:
    """Três vídeos 16:9 diferentes, com 48 frames cada."""
    return [
        make_video("ato1", "testsrc2=size=320x180:rate=24:duration=2"),
        make_video("ato2", "mandelbrot=size=320x180:rate=24,trim=end_frame=48"),
        make_video("ato3", "smptebars=size=320x180:rate=24:duration=2"),
    ]
