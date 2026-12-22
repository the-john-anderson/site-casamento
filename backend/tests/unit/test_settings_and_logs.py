import logging
import time
from typing import TYPE_CHECKING

import pytest
from pydantic import SecretStr, TypeAdapter, ValidationError

from app.domain.errors import StorageError
from app.infra.catalog import load_catalog
from app.infra.config import Environment, Settings, SplitRule
from app.infra.logging import configure_logging, log_access
from app.infra.redaction import redact, redact_field
from app.infra.request_context import RequestContext, set_request_context, trace_id_from
from tests.factories import VALID_CARD, VALID_CPF

if TYPE_CHECKING:
    from pathlib import Path

    from app.domain.models import Catalog

LONG_SECRET = "x" * 40
_objects: TypeAdapter[dict[str, object]] = TypeAdapter(dict[str, object])


def _production(**changes: object) -> dict[str, object]:
    values: dict[str, object] = {
        "environment": Environment.PRODUCTION,
        "payment_provider": "asaas",
        "asaas_api_key": SecretStr(LONG_SECRET),
        "asaas_base_url": "https://api.asaas.com",
        "asaas_webhook_token": SecretStr(LONG_SECRET),
        "email_provider": "resend",
        "resend_api_key": SecretStr(LONG_SECRET),
        "email_from": "Lojinha <lojinha@loja.test>",
        "couple_emails": "john@example.com, laila@example.com",
        "admin_auth_mode": "cloudflare",
        "cf_access_team_domain": "https://noivos.cloudflareaccess.com",
        "cf_access_aud": LONG_SECRET,
        "idempotency_secret": SecretStr(LONG_SECRET),
        "cookie_secure": True,
    }
    return values | changes


def test_development_starts_without_configuration() -> None:
    settings = Settings()
    assert settings.payment_provider == settings.email_provider == "mock"
    assert settings.catalog_path.exists()


def test_production_accepts_a_complete_configuration() -> None:
    settings = Settings.model_validate(_production(trusted_proxies="172.16.0.0/12, ::1"))
    assert settings.is_production
    assert settings.couple_emails == ("john@example.com", "laila@example.com")
    assert len(settings.trusted_proxies) == 2


@pytest.mark.parametrize(
    "changes",
    [
        {"payment_provider": "mock"},
        {"email_provider": "mock"},
        {"admin_auth_mode": "dev"},
        {"cookie_secure": False},
        {"asaas_webhook_token": SecretStr("curto")},
        {"idempotency_secret": SecretStr("curto")},
        {"asaas_api_key": None},
        {"resend_api_key": SecretStr("")},
        {"cf_access_aud": None},
        {"couple_emails": ""},
        {"asaas_base_url": "http://api.asaas.com"},
        {"payment_max_installments": 22},
        {"trusted_proxies": "0.0.0.0/0"},
        {"trusted_proxies": "10.0.0.0/8, ::/0"},
        {"trusted_proxies": "0.0.0.0/1, 128.0.0.0/1"},
        {"trusted_proxies": "2000::/3"},
        {"trusted_proxies": "qualquer"},
        {"cf_access_team_domain": "https://noivos.cloudflareaccess.com.golpe.example"},
        {"cf_access_team_domain": "http://noivos.cloudflareaccess.com"},
        {"asaas_base_url": "https://api.asaas.com@golpe.example"},
        {"asaas_base_url": "https://api.asaas.com/v3"},
        {"asaas_webhook_token": SecretStr(" " * 40)},
        {"idempotency_secret": SecretStr(" " * 40)},
        {"admin_auth_mode": "nenhum"},
        {"environment": "prod"},
        {"max_body_bytes": 0},
        {"rate_limit_orders": 0},
        {"desconhecido": 1},
    ],
)
def test_production_refuses_unsafe_configuration(changes: dict[str, object]) -> None:
    with pytest.raises(ValidationError) as caught:
        _ = Settings.model_validate(_production(**changes))
    assert LONG_SECRET not in str(caught.value)


@pytest.mark.parametrize("name", ["asaas_api_key", "asaas_webhook_token", "resend_api_key"])
@pytest.mark.parametrize("dirt", [" ", "\n", "\t", "\x00", "ç", "\u200b"])
def test_secrets_copied_with_dirt_are_refused_at_startup(name: str, dirt: str) -> None:
    for value in (LONG_SECRET + dirt, dirt + LONG_SECRET, LONG_SECRET[:20] + dirt + LONG_SECRET[20:]):
        with pytest.raises(ValidationError) as caught:
            _ = Settings.model_validate(_production(**{name: SecretStr(value)}))
        assert LONG_SECRET[:20] not in str(caught.value)


@pytest.mark.parametrize("missing", ["asaas_webhook_token", "idempotency_secret", "email_from"])
def test_production_requires_explicit_values(missing: str) -> None:
    values = _production()
    del values[missing]
    with pytest.raises(ValidationError):
        _ = Settings.model_validate(values)


@pytest.mark.parametrize("sender", ["lojinha@loja.test", "Lojinha <lojinha@loja.test>", "Poké Mart <a@mail.loja.test>"])
def test_production_accepts_a_real_sender(sender: str) -> None:
    assert Settings.model_validate(_production(email_from=sender)).email_from == sender


@pytest.mark.parametrize(
    "sender",
    [
        "Lojinha",
        " ",
        "Lojinha <lojinha@loja.test",
        "Lojinha lojinha@loja.test",
        "Lojinha <lojinha>",
        "Lojinha <lojinha@loja.test> ",
        "Loji<nha <lojinha@loja.test>",
        "Lojinha\n<lojinha@loja.test>",
        "lojinha@loja.test\n",
        "a\nb",
    ],
)
def test_a_malformed_sender_is_refused_at_startup(sender: str) -> None:
    with pytest.raises(ValidationError, match="email_from"):
        _ = Settings.model_validate({"email_from": sender})


@pytest.mark.parametrize(
    "sender",
    [
        "Lojinha <lojinha@example.com>",
        "lojinha@Mail.Example.com",
        "Poké Mart de Casamento <lojinha@seu-dominio.example>",
    ],
)
def test_production_refuses_the_sender_of_the_template(sender: str) -> None:
    assert Settings.model_validate({"email_from": sender}).email_from == sender
    with pytest.raises(ValidationError, match="EMAIL_FROM"):
        _ = Settings.model_validate(_production(email_from=sender))


def test_split_uses_exactly_one_value() -> None:
    assert SplitRule.model_validate({"walletId": "w", "percentualValue": 10}).fixed_value is None
    for values in ({"walletId": "w"}, {"walletId": "w", "percentualValue": 10, "fixedValue": 5}):
        with pytest.raises(ValidationError):
            _ = SplitRule.model_validate(values)
    with pytest.raises(ValidationError):
        _ = Settings.model_validate(
            {"asaas_split": [{"walletId": "a", "percentualValue": 60}, {"walletId": "b", "percentualValue": 41}]}
        )


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ('"min_percent": 1,', '"min_percent": 2,'),
        ('"id": "air-fryer"', '"id": "sofa-soneca"'),
        ('"category_id": "faxina"', '"category_id": "inexistente"'),
        ('"price": "30.00"', '"price": "29.99"'),
        ('"price": "30.00"', '"price": 30.0'),
        ('"id": "gold"', '"id": "legendary"'),
    ],
)
def test_catalog_refuses_inconsistent_files(tmp_path: Path, catalog: Catalog, old: str, new: str) -> None:
    assert len(catalog.items) in range(12, 17)
    original = Settings().catalog_path.read_text(encoding="utf-8")
    assert old in original
    path = tmp_path / "catalog.json"
    _ = path.write_text(original.replace(old, new), encoding="utf-8")
    with pytest.raises(ValidationError):
        _ = load_catalog(path)


@pytest.mark.parametrize(
    "text",
    [
        f"cpf {VALID_CPF}",
        "cpf 529.982.247-25",
        f"cartão {VALID_CARD}",
        "cartão 4111 1111 1111 1111",
        "maria@example.com",
        "Bearer abc.def-ghi",
        "$aact_prod_000abc::def",
        "re_abcdefghijkl",
        "eyJhbGciOi.eyJzdWIi.c2ln",
        "order_token=segredo; Path=/",
    ],
)
def test_redacts_values(text: str) -> None:
    redacted = str(redact({"nested": [text]}))
    assert "[REDACTED]" in redacted
    assert text not in redacted


@pytest.mark.parametrize("piece", ["eyJ-", "eyJ-a-", "eyJ.", "1 ", "4111", "a.", "a@", "Bearer ", "re_", "$aact_"])
def test_redaction_time_grows_with_the_text_and_not_with_its_square(piece: str) -> None:
    """Um texto hostil não pode segurar o servidor: 512 KiB levariam mais de um minuto no jeito quadrático."""
    text = piece * (512 * 1024 // len(piece))
    started = time.process_time()
    _ = redact(text)
    assert time.process_time() - started < 5


def test_redaction_keeps_harmless_values() -> None:
    order_id = "0198c0de-1234-7000-8000-123456789012"
    assert redact({"order_id": order_id, "n": 3, "ok": True, "none": None}) == {
        "order_id": order_id,
        "n": 3,
        "ok": True,
        "none": None,
    }
    assert redact(int(VALID_CPF)) == "[REDACTED]"
    assert redact_field("cardNumber", "x") == "[REDACTED]"
    assert redact(StorageError(f"falhou {VALID_CPF}")) == "falhou [REDACTED]"


def test_logs_are_json_and_redacted(capsys: pytest.CaptureFixture[str]) -> None:
    root = logging.getLogger()
    previous = (root.handlers, root.level)
    try:
        configure_logging("INFO")
        set_request_context(RequestContext(request_id="req-1", trace_id="a" * 32, path="/api/x", client_ip="::1"))
        error_info = StorageError(f"cpf {VALID_CPF}")
        logging.getLogger("app.teste").error(
            "falhou", exc_info=error_info, extra={"payer_name": "Maria", "color_message": "x"}
        )
        log_access(method="GET", path="/api/x", status=200, duration_ms=1.5, email="noivos@example.com")
    finally:
        root.handlers, level = previous
        root.setLevel(level)
    error, access = capsys.readouterr().out.strip().splitlines()
    assert VALID_CPF not in error
    assert "Maria" not in error
    assert "StorageError" in error
    assert "color_message" not in error
    assert '"request_id": "req-1"' in error
    fields = _objects.validate_json(access)
    assert set(fields) == {"ts", "request_id", "trace_id", "email", "method", "path", "status", "duration_ms"}
    assert '"email": "noivos@example.com"' in access


def test_trace_id_continues_only_valid_headers() -> None:
    trace = "4bf92f3577b34da6a3ce929d0e0e4736"
    assert trace_id_from(f"00-{trace}-00f067aa0ba902b7-01") == trace
    for invalid in (None, "lixo", f"00-{'0' * 32}-00f067aa0ba902b7-01", f"ff-{trace}-00f067aa0ba902b7-01"):
        assert trace_id_from(invalid) != trace
        assert len(trace_id_from(invalid)) == 32
