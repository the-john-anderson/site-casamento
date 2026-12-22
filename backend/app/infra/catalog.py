from typing import TYPE_CHECKING

from pydantic import TypeAdapter

from app.domain.models import Catalog

if TYPE_CHECKING:
    from pathlib import Path

_adapter: TypeAdapter[Catalog] = TypeAdapter(Catalog)


def load_catalog(path: Path) -> Catalog:
    """Valida o catálogo na inicialização: arquivo inválido impede o app de subir."""
    return _adapter.validate_json(path.read_bytes())
