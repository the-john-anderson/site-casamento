"""Entrada ASGI: `uvicorn app.main:app`. Configuração inválida impede o processo de subir."""

from app.api.application import create_app
from app.composition import build_services
from app.infra.config import Settings
from app.infra.logging import configure_logging

_settings = Settings()
configure_logging(_settings.log_level)
app = create_app(build_services(_settings))
