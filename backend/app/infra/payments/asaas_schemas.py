"""Formatos do Asaas. Campos que não usamos são ignorados: a API deles cresce sem aviso."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, WithJsonSchema

from app.infra.payments.dates import SAO_PAULO


class _AsaasModel(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True, hide_input_in_errors=True)


def _to_utc(value: datetime) -> datetime:
    """As datas vêm como "AAAA-MM-DD HH:MM:SS", sem fuso, no horário de São Paulo."""
    try:
        return (value if value.tzinfo else value.replace(tzinfo=SAO_PAULO)).astimezone(UTC)
    except OverflowError as exc:
        message = "data fora do intervalo"
        raise ValueError(message) from exc


ExternalId = Annotated[str, Field(min_length=1, max_length=200)]


class AsaasCustomer(_AsaasModel):
    id: ExternalId


class AsaasPayment(_AsaasModel):
    id: ExternalId
    installment: ExternalId | None = None
    deleted: bool = False


class AsaasPaymentList(_AsaasModel):
    # Obrigatório: uma resposta sem a lista não pode ser lida como "nenhuma cobrança".
    data: tuple[AsaasPayment, ...]


class AsaasPixQrCode(_AsaasModel):
    # Vai para o banco: o tamanho é o de um QR Code com muita folga, e não o que o gateway quiser mandar.
    encoded_image: Annotated[str, Field(alias="encodedImage", min_length=1, max_length=256 * 1024)]
    payload: Annotated[str, Field(min_length=1, max_length=4096)]
    expiration_date: Annotated[datetime, Field(alias="expirationDate"), AfterValidator(_to_utc)]


class AsaasError(_AsaasModel):
    code: str = ""


class AsaasErrorList(_AsaasModel):
    errors: tuple[AsaasError, ...] = ()


class AsaasWebhookPayment(_AsaasModel):
    id: ExternalId | None = None
    installment: ExternalId | None = None
    external_reference: Annotated[str | None, Field(alias="externalReference")] = None
    # O Pydantic lê o número do JSON pelo texto mais curto, então 370.10 vira Decimal("370.1") sem erro binário.
    value: Annotated[
        Decimal | None, Field(allow_inf_nan=False), WithJsonSchema({"type": ["number", "null"]}, mode="validation")
    ] = None


class AsaasWebhook(_AsaasModel):
    id: ExternalId
    event: Annotated[str, Field(min_length=1, max_length=100)]
    payment: AsaasWebhookPayment | None = None
