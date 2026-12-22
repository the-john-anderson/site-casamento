"""Serviço HTTP de mentira: respostas roteirizadas por rota e registro do que foi pedido."""

from dataclasses import dataclass, field

import httpx
from pydantic import JsonValue, TypeAdapter

_objects: TypeAdapter[dict[str, JsonValue]] = TypeAdapter(dict[str, JsonValue])

type Reply = httpx.Response | Exception


@dataclass
class FakeHttp:
    """`replies` usa a chave "MÉTODO /caminho"; a última resposta de cada rota se repete."""

    replies: dict[str, list[Reply]]
    requests: list[httpx.Request] = field(default_factory=list)

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self._answer))

    def sent(self, route: str) -> list[httpx.Request]:
        return [request for request in self.requests if _route(request) == route]

    def _answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        script = self.replies[_route(request)]
        reply = script.pop(0) if len(script) > 1 else script[0]
        if isinstance(reply, Exception):
            raise reply
        return httpx.Response(reply.status_code, headers=reply.headers, content=reply.content)


def _route(request: httpx.Request) -> str:
    return f"{request.method} {request.url.path}"


def body_of(request: httpx.Request) -> dict[str, JsonValue]:
    return _objects.validate_json(request.content)


def reply(status: int = 200, body: object = None) -> httpx.Response:
    return httpx.Response(status, json=body)


def errors(*codes: str, status: int = 400) -> httpx.Response:
    return reply(status, {"errors": [{"code": code, "description": "Texto com CPF 52998224725"} for code in codes]})


def number_text(request: httpx.Request, name: str) -> str:
    """O número exatamente como foi escrito no JSON, sem passar por `float`."""
    _, _, rest = request.content.decode().partition(f'"{name}":')
    return rest.partition(",")[0].rstrip("}]")
