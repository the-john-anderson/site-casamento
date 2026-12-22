"""`python -m app`: sobe o servidor com HOST e PORT da configuração."""

from typing import Final

import uvicorn

from app.infra.config import Settings

_GRACEFUL_SHUTDOWN_SECONDS: Final = 10


def main() -> None:
    settings = Settings()
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        # Um só processo: SQLite, limites por IP e avisos do SSE vivem na memória dele.
        workers=1,
        access_log=False,
        server_header=False,
        # Quem decide se um cabeçalho de proxy vale é TRUSTED_PROXIES, a partir do endereço real da conexão.
        proxy_headers=False,
        timeout_graceful_shutdown=_GRACEFUL_SHUTDOWN_SECONDS,
    )


if __name__ == "__main__":
    main()
