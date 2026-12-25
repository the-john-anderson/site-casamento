"""Canários: dados inconfundíveis entram por toda parte e não podem aparecer onde não devem."""

import json
import re
import sqlite3
from contextlib import closing, contextmanager
from typing import TYPE_CHECKING, Final
from uuid import uuid4

import httpx
import pytest

from app.infra.logging import configure_logging
from tests.access_tokens import access_token
from tests.adversarial.production import (
    ASAAS_KEY,
    IDEMPOTENCY_SECRET,
    QR_CODE,
    RESEND_KEY,
    WEBHOOK_TOKEN,
    Production,
    running_production,
)
from tests.adversarial.support import assert_problem, order_id_of, order_token_of
from tests.factories import card_payment, pix_payload
from tests.fake_http import errors, reply
from tests.log_state import restored_logging

if TYPE_CHECKING:
    from collections.abc import Generator
    from pathlib import Path

pytestmark = pytest.mark.anyio

CPF: Final = "86413579200"
CARD: Final = "4539578763621486"
CVV: Final = "7391"
EMAIL: Final = "canario.fiscal@pagador-secreto.example"
NAME: Final = "Zenobia Quintaneiro"
HOLDER: Final = "ZENOBIA Q CANARIA"
PHONE: Final = "11976543219"
POSTAL_CODE: Final = "78945123"
ADDRESS_NUMBER: Final = "9876B"
CLIENT_IP: Final = "198.51.100.77"
ELO_4_CARD: Final = "4011780000000006"

NUMBERS: Final = (CPF, "864.135.792-00", CARD, "4539 5787 6362 1486")
BILLING_AND_IP: Final = (PHONE, POSTAL_CODE, ADDRESS_NUMBER, CLIENT_IP)
PERSONAL: Final = (EMAIL, "Zenobia", "ZENOBIA", "Quintaneiro", *BILLING_AND_IP)
# Sozinho, e não como pedaço de um id ou de um horário: três ou quatro dígitos aparecem em qualquer hexadecimal.
LONE_CVV: Final = re.compile(rf"(?<![0-9A-Za-z.-]){CVV}(?![0-9A-Za-z-])")

PAYER: Final = {"full_name": NAME, "cpf": CPF, "email": EMAIL}
PAYMENT: Final = {
    "method": "credit_card",
    "installments": 1,
    "card": {"holder_name": HOLDER, "number": CARD, "expiry_month": "05", "expiry_year": "2090", "cvv": CVV},
    "billing": {"postal_code": POSTAL_CODE, "address_number": ADDRESS_NUMBER, "phone": PHONE},
}


@contextmanager
def _verbose_logs() -> Generator[None]:
    """Até no nível mais falador os dados ficam de fora. Não é fixture: o stdout do `capsys` muda antes do teste."""
    with restored_logging():
        configure_logging("DEBUG")
        yield


def _assert_clean(text: str, *needles: str) -> None:
    for needle in needles:
        position = text.find(needle)
        assert position < 0, f"vazou perto de: {text[max(0, position - 80) : position]!r}"
    leaked = LONE_CVV.search(text)
    assert leaked is None, f"CVV perto de: {text[max(0, leaked.start() - 80) : leaked.start()]!r}"


async def _broken_orders(shop: Production) -> list[httpx.Response]:
    """Pedidos em que os dados chegam no campo errado, com o tipo errado ou em um JSON quebrado."""
    card = PAYMENT["card"]
    assert isinstance(card, dict)
    order = pix_payload(payer=PAYER, payment=PAYMENT)
    bodies: list[object] = [
        order | {CARD: CPF},
        order | {"payer": PAYER | {"cpf": int(CPF)}},
        order | {"payer": PAYER | {CPF: EMAIL}},
        order | {"payer": PAYER | {"email": f"{EMAIL} {CPF}"}},
        order | {"payment": PAYMENT | {"card": card | {"number": f"{CARD}1"}}},
        order | {"payment": PAYMENT | {"card": card | {"cvv": f"{CVV}{CVV}"}}},
        order | {"payment": PAYMENT | {"card": card | {"expiry_month": CVV}}},
        order | {"payment": PAYMENT | {"method": CARD}},
        order | {"lines": [{"item_id": CARD, "amount": "320.00"}]},
        order | {"lines": [{"item_id": "sofa-soneca", "amount": CARD}]},
        order | {"immortal_tier": CPF},
        order | {"message": f"{NAME} http://golpe.example/{CPF}"},
        order | {"nickname": f"{EMAIL} http://golpe.example/{CARD}"},
        order | {"immortal_tier": "none", "message": f"{NAME}, CPF {CPF}", "nickname": NAME},
        order | {"privacy_version": CPF},
        order | {"privacy_version": [CARD, EMAIL]},
        [CPF, CARD],
        CARD,
    ]
    contents = [*(json.dumps(body) for body in bodies), json.dumps(order)[:-3], json.dumps(order).replace(":", "=")]
    headers = {"Content-Type": "application/json"}
    return [
        await shop.client.post("/api/orders", content=content, headers=headers | {"Idempotency-Key": str(uuid4())})
        for content in contents
    ]


async def _gateway_trouble(shop: Production) -> list[httpx.Response]:
    """O gateway repete os dados do pagador nas respostas de erro, e às vezes o próprio cliente HTTP falha."""
    echo = f"Cartão {CARD} de {NAME}, CPF {CPF}, {EMAIL}"
    answers: list[httpx.Response | Exception] = [
        reply(400, {"errors": [{"code": "invalid_creditCard", "description": echo}]}),
        errors(f"cpf_{CPF}", "invalid_value"),
        httpx.Response(500, text=f"<html>{echo}</html>"),
        httpx.Response(200, text=echo),
        reply(200, {"id": {"echo": echo}}),
        httpx.ReadTimeout(echo),
        httpx.ConnectError(echo),
        # O log guarda a mensagem de um erro inesperado. O filtro reconhece estes três pelo formato; um nome solto em
        # texto livre, não. Por isso o app nunca escreve dados do pagador em exceções.
        RuntimeError(f"cartão {CARD}, CPF {CPF}, {EMAIL}"),
    ]
    responses: list[httpx.Response] = []
    for answer in answers:
        shop.network.answers["payments"] = answer
        responses.append(await shop.order(payer=PAYER, payment=PAYMENT))
    return responses


async def _careless_urls(shop: Production) -> list[httpx.Response]:
    return [
        await shop.client.get(path)
        for path in (
            f"/api/orders/{CPF}",
            f"/api/{CARD}/{EMAIL}",
            f"/api/mural?cpf={CPF}&before={CARD}&limit={CVV}",
            f"/api/mural?limit={CPF}",
        )
    ]


async def test_canaries_never_leave_their_cage(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    with _verbose_logs():
        await _release_canaries(tmp_path, capsys)


async def _release_canaries(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    async with running_production(tmp_path) as shop:
        shop.client.headers["CF-Connecting-IP"] = CLIENT_IP
        created = await shop.order(payer=PAYER, payment=PAYMENT)
        assert created.status_code == 201
        order_id, token = order_id_of(created), order_token_of(created)
        assert (await shop.webhook("PAYMENT_CONFIRMED", order_id)).status_code == 200
        emails = [await shop.next_email(), await shop.next_email()]
        public = [
            created,
            await shop.client.get(f"/api/orders/{order_id}", headers={"Cookie": f"order_token={token}"}),
            await shop.client.get(f"/api/orders/{order_id}/events", headers={"Cookie": f"order_token={token}"}),
            await shop.client.get("/api/mural"),
            await shop.client.get("/api/catalog"),
            *await _broken_orders(shop),
            *await _gateway_trouble(shop),
            *await _careless_urls(shop),
        ]
        unread = await shop.client.post(
            "/api/webhooks/asaas",
            json={"payment": {"creditCard": {"number": CARD}, "cpfCnpj": CPF, "value": NAME}},
            headers={"asaas-access-token": WEBHOOK_TOKEN},
        )
        public.append(unread)
        admin = [
            await shop.client.get(f"/api/admin/{page}", headers={"Cf-Access-Jwt-Assertion": access_token()})
            for page in ("orders", "summary", "mural")
        ]
        assert '"nickname":"Tia do Pavê"' in public[3].text
        files = _raw_files(tmp_path)
        assert files["pokemart.db-wal"]

    logs = capsys.readouterr().out
    assert "asaas_request_failed" in logs
    assert "unhandled_error" in logs
    assert "webhook_unreadable" in logs
    secrets = (ASAAS_KEY, RESEND_KEY, WEBHOOK_TOKEN, IDEMPOTENCY_SECRET, token)
    _assert_clean(logs, *NUMBERS, *PERSONAL, *secrets, access_token().rpartition(".")[0])

    for response in public:
        visible = response.text.replace(str(response.request.url.path), "")
        _assert_clean(visible, *NUMBERS, *PERSONAL, *secrets[:-1])
    for response in admin:
        assert response.status_code == 200
        _assert_clean(response.text, *NUMBERS, *BILLING_AND_IP, HOLDER, *secrets)
    for request in emails:
        _assert_clean(request.content.decode(), *NUMBERS, *BILLING_AND_IP, HOLDER, *secrets)

    for name, raw in (*files.items(), *_raw_files(tmp_path).items()):
        for needle in (*NUMBERS, *BILLING_AND_IP, HOLDER, *secrets, "ccv", "cvv"):
            assert needle.encode() not in raw, f"{needle!r} em {name}"
    _assert_no_cell_has_the_cvv(tmp_path / "pokemart.db")


def _raw_files(folder: Path) -> dict[str, bytes]:
    return {path.name: path.read_bytes() for path in folder.iterdir()}


def _assert_no_cell_has_the_cvv(path: Path) -> None:
    """Quatro dígitos soltos podem surgir por acaso nos bytes do arquivo, então o CVV é procurado célula a célula."""
    with closing(sqlite3.connect(path)) as connection:
        dump = [line for line in connection.iterdump() if line.startswith("INSERT")]
    assert {line.split('"')[1] for line in dump} >= {"orders", "webhook_events", "email_outbox"}
    for line in dump:
        assert not LONE_CVV.search(line), line[:40]


async def test_only_the_gateway_receives_the_tax_and_card_data(tmp_path: Path) -> None:
    async with running_production(tmp_path) as shop:
        created = await shop.order(payer=PAYER, payment=PAYMENT)
        _ = await shop.webhook("PAYMENT_CONFIRMED", order_id_of(created))
        _ = await shop.next_email(), await shop.next_email()
        requests = [(request.url, request.content.decode()) for request in shop.network.requests]
        assert {url.path for url, body in requests if CPF in body or CARD in body} == {"/v3/customers", "/v3/payments"}
        assert all(CPF not in str(url) for url, _ in requests)


async def test_errors_name_the_field_without_repeating_what_was_sent(tmp_path: Path) -> None:
    async with running_production(tmp_path) as shop:
        wrong = PAYER | {"cpf": CPF[:-1] + "9", "email": CPF}
        problem = assert_problem(await shop.order(payer=wrong, payment=PAYMENT), 422, "validation")
        assert "payer.cpf" in str(problem["errors"])
        assert "payer.email" in str(problem["errors"])
        assert CPF[:-1] not in str(problem)


async def test_blank_nickname_never_leaks_civil_name_to_mural(tmp_path: Path) -> None:
    async with running_production(tmp_path) as shop:
        for nickname in (None, "", "   "):
            created = await shop.order(payer=PAYER, nickname=nickname, message="Felicidades sem nome!")
            assert created.status_code == 201
            assert (await shop.webhook("PAYMENT_CONFIRMED", order_id_of(created))).status_code == 200
            _ = await shop.next_email(), await shop.next_email()
        public_mural = await shop.client.get("/api/mural")
        admin_mural = await shop.client.get("/api/admin/mural", headers={"Cf-Access-Jwt-Assertion": access_token()})
        for response in (public_mural, admin_mural):
            assert response.status_code == 200
            assert response.text.count('"nickname":"Anônimo"') == 3
            _assert_clean(response.text, *NUMBERS, *PERSONAL)


async def test_anonymization_erases_personal_bytes_from_db_and_wal(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Os dados pessoais precisam sumir dos bytes reais do `.db` e do `-wal`, não só das queries SQL."""
    nickname = "ApelidoCanarioUnico"
    message = "RecadoCanarioSuperUnico"
    qr_image = "QRIMAGE_CANARIO_SECRETO_XYZ"
    qr_payload = "PIXCOPYPASTE_CANARIO_SECRETO_XYZ"
    needles = (NAME, "Zenobia", "Quintaneiro", EMAIL, nickname, message, qr_image, qr_payload, CPF, CARD)

    with _verbose_logs():
        async with running_production(tmp_path) as shop:
            shop.network.answers["qr_code"] = reply(200, QR_CODE | {"encodedImage": qr_image, "payload": qr_payload})
            created = await shop.order(payer=PAYER, nickname=nickname, message=message)
            assert created.status_code == 201
            order_id = order_id_of(created)
            cookies = created.headers.get_list("set-cookie")
            assert len(cookies) == 1
            attributes = [part.strip().lower() for part in cookies[0].split(";")]
            assert {"httponly", "samesite=strict", "secure", f"path=/api/orders/{order_id}"} <= set(attributes)
            assert (await shop.webhook("PAYMENT_CONFIRMED", order_id)).status_code == 200
            _ = await shop.next_email(), await shop.next_email()

            before = b"".join(_raw_files(tmp_path).values())
            for stored_pii in (NAME, EMAIL, nickname, message, qr_image, qr_payload):
                assert stored_pii.encode() in before, f"esperava {stored_pii!r} no banco antes de anonimizar"

            erased = await shop.client.delete(
                f"/api/admin/orders/{order_id}/personal-data",
                headers={"Cf-Access-Jwt-Assertion": access_token()},
            )
            assert erased.status_code == 200, erased.text

            while_open = _raw_files(tmp_path)
            assert while_open.get("pokemart.db-wal", b"") == b""
            for filename, raw in while_open.items():
                for needle in needles:
                    assert needle.encode() not in raw, f"{needle!r} ainda nos bytes de {filename} (aberto)"

        for filename, raw in _raw_files(tmp_path).items():
            for needle in needles:
                assert needle.encode() not in raw, f"{needle!r} ainda nos bytes de {filename} (fechado)"

    logs = capsys.readouterr().out
    assert "order_anonymized" in logs
    _assert_clean(logs, *needles)


async def test_brand_installment_refusal_never_leaks_card_or_brand_policy(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    with _verbose_logs():
        async with running_production(tmp_path) as shop:
            response = await shop.order(payer=PAYER, payment=card_payment(ELO_4_CARD, installments=13))
            problem = assert_problem(response, 422, "installments-invalid")
            assert ELO_4_CARD not in response.text
            assert ELO_4_CARD[:6] not in response.text
            assert "Visa" not in str(problem["detail"])
            assert "Mastercard" not in str(problem["detail"])
            assert shop.charges() == 0
    logs = capsys.readouterr().out
    _assert_clean(logs, ELO_4_CARD, *NUMBERS, *PERSONAL)
