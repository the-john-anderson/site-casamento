"""O `configure_logging` muda os loggers do processo inteiro, e o stdout que o teste capturou se fecha no fim dele."""

import logging
from contextlib import contextmanager
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Generator


@contextmanager
def restored_logging() -> Generator[None]:
    """Devolve no fim o que estava configurado antes."""
    loggers = (logging.getLogger(), logging.getLogger("pokemart.access"))
    saved = [(logger, logger.handlers, logger.level, logger.propagate) for logger in loggers]
    try:
        yield
    finally:
        for logger, handlers, level, propagate in saved:
            logger.handlers, logger.propagate = handlers, propagate
            # O setLevel também limpa o cache de níveis dos loggers filhos.
            logger.setLevel(level)
