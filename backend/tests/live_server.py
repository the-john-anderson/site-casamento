"""O app em um uvicorn de verdade, em outra thread, com o mesmo parser HTTP e a mesma rede da produção."""

import socket
import threading
import time
from contextlib import contextmanager
from typing import TYPE_CHECKING, Final

import uvicorn
from pydantic import TypeAdapter

if TYPE_CHECKING:
    from collections.abc import Generator

    from fastapi import FastAPI

_START_SECONDS: Final = 10
_address: TypeAdapter[tuple[str, int]] = TypeAdapter(tuple[str, int])


@contextmanager
def live_server(app: FastAPI) -> Generator[tuple[str, int]]:
    config = uvicorn.Config(
        app, access_log=False, log_config=None, server_header=False, proxy_headers=False, timeout_graceful_shutdown=2
    )
    server = uvicorn.Server(config)
    with socket.create_server(("127.0.0.1", 0)) as listener:
        thread = threading.Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + _START_SECONDS
            while not server.started:
                assert thread.is_alive()
                assert time.monotonic() < deadline
                time.sleep(0.01)
            yield _address.validate_python(listener.getsockname())
        finally:
            server.should_exit = True
            thread.join(_START_SECONDS)
    assert not thread.is_alive()
