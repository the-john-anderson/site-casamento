"""Objetos de valor, entidades e comandos. Tudo imutável, estrito e sem campos extras."""

from datetime import UTC, datetime
from decimal import Decimal
from enum import StrEnum
from itertools import pairwise
from typing import Annotated, Final, Literal, NewType, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic_core import PydanticCustomError

from app.domain.documents import is_card_expired, is_valid_card_number, is_valid_cpf
from app.domain.money import Money

OrderId = NewType("OrderId", UUID)
MuralEntryId = NewType("MuralEntryId", UUID)
OutboxId = NewType("OutboxId", UUID)

# Versão vigente dos Termos de Uso e da Política de Privacidade. Muda junto com a do frontend (core/legal/legal.ts).
PRIVACY_VERSION: Final = "2026-12-24"
# Assina o recado de quem não informou apelido. O nome civil do pagador nunca entra no lugar.
ANONYMOUS_NICKNAME: Final = "Anônimo"
# O Asaas aceita até 21 parcelas em Visa e Mastercard e até 12 nas outras bandeiras.
MAX_INSTALLMENTS: Final = 21
MAX_INSTALLMENTS_OTHER_BRANDS: Final = 12
# Teto do texto cru, antes da normalização; o limite real (280/40) é contado depois dela.
_RAW_TEXT_MAX: Final = 2000
_CATALOG_SIZE: Final = range(12, 17)
_CATEGORY_COUNT: Final = 6
_UPSELL_MIN: Final = Decimal("30.00")
_UPSELL_MAX: Final = Decimal("50.00")

Slug = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=64)]
CatalogText = Annotated[str, StringConstraints(min_length=1, max_length=300)]


class DomainModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, hide_input_in_errors=True)


class OrderStatus(StrEnum):
    PENDING = "pending"
    PAID = "paid"
    DECLINED = "declined"
    EXPIRED = "expired"
    REFUNDED = "refunded"


FINAL_STATUSES: Final = frozenset({OrderStatus.PAID, OrderStatus.DECLINED, OrderStatus.EXPIRED, OrderStatus.REFUNDED})


class PaymentMethod(StrEnum):
    PIX = "pix"
    CREDIT_CARD = "credit_card"


class ImmortalTier(StrEnum):
    """Nível do recado. `none` é o pedido sem recado: não soma nada e nunca vai para o mural."""

    NONE = "none"
    COMMON = "common"
    GOLD = "gold"
    LEGENDARY = "legendary"


class ChargeState(StrEnum):
    """Situação da cobrança no gateway, separada do status que o convidado vê."""

    IN_FLIGHT = "in_flight"
    CREATED = "created"
    AMBIGUOUS = "ambiguous"
    NOT_CHARGED = "not_charged"


class PaymentEventKind(StrEnum):
    PAID = "paid"
    EXPIRED = "expired"
    DECLINED = "declined"
    REFUNDED = "refunded"
    IGNORED = "ignored"


class EmailKind(StrEnum):
    COUPLE_ALERT = "couple_alert"
    GUEST_RECEIPT = "guest_receipt"


# --- Catálogo -----------------------------------------------------------------------------------------------------

_PAID_TIERS: Final = (ImmortalTier.COMMON, ImmortalTier.GOLD, ImmortalTier.LEGENDARY)


class Category(DomainModel):
    id: Slug
    name: CatalogText
    tagline: CatalogText


class Caption(DomainModel):
    min_percent: Annotated[int, Field(ge=1, le=100)]
    text: CatalogText


class CatalogItem(DomainModel):
    id: Slug
    category_id: Slug
    name: CatalogText
    description: CatalogText
    price: Annotated[Money, Field(gt=0)]
    sprite: Slug
    captions: Annotated[tuple[Caption, ...], Field(min_length=1)]
    overkill_caption: CatalogText
    upsell: bool

    @model_validator(mode="after")
    def _check_item(self) -> Self:
        percents = [caption.min_percent for caption in self.captions]
        if percents[0] != 1 or percents != sorted(set(percents)):
            message = f"{self.id}: as legendas devem começar em 1% e ser crescentes"
            raise ValueError(message)
        if self.upsell and not _UPSELL_MIN <= self.price <= _UPSELL_MAX:
            message = f"{self.id}: item de upsell deve custar entre R$ 30 e R$ 50"
            raise ValueError(message)
        return self


class Chip(DomainModel):
    id: Slug
    label: CatalogText
    percent: Annotated[int, Field(ge=1, le=100)]


class ImmortalOffer(DomainModel):
    id: Literal[ImmortalTier.COMMON, ImmortalTier.GOLD, ImmortalTier.LEGENDARY]
    name: CatalogText
    price: Annotated[Money, Field(gt=0)]
    description: CatalogText


class Catalog(DomainModel):
    categories: tuple[Category, ...]
    items: tuple[CatalogItem, ...]
    chips: Annotated[tuple[Chip, ...], Field(min_length=1)]
    default_percent: Annotated[int, Field(ge=1, le=100)]
    immortal_tiers: tuple[ImmortalOffer, ...]

    @model_validator(mode="after")
    def _check_catalog(self) -> Self:
        problems = [
            message
            for failed, message in (
                (len(self.categories) != _CATEGORY_COUNT, "o catálogo precisa de 6 categorias"),
                (len(self.items) not in _CATALOG_SIZE, "o catálogo precisa de 12 a 16 itens"),
                (_has_duplicates([category.id for category in self.categories]), "categoria repetida"),
                (_has_duplicates([item.id for item in self.items]), "item repetido"),
                (_has_duplicates([chip.id for chip in self.chips]), "chip repetido"),
                (
                    {item.category_id for item in self.items} != {category.id for category in self.categories},
                    "toda categoria precisa de itens e todo item, de uma categoria existente",
                ),
                (
                    tuple(offer.id for offer in self.immortal_tiers) != _PAID_TIERS,
                    "os recados são exatamente três, nesta ordem: common, gold e legendary",
                ),
                (
                    not _is_increasing([offer.price for offer in self.immortal_tiers]),
                    "o preço do recado precisa subir a cada nível",
                ),
            )
            if failed
        ]
        if problems:
            raise ValueError("; ".join(problems))
        return self

    def item(self, item_id: str) -> CatalogItem | None:
        return next((item for item in self.items if item.id == item_id), None)

    def immortal_price(self, tier: ImmortalTier) -> Decimal:
        return next((offer.price for offer in self.immortal_tiers if offer.id == tier), Decimal("0.00"))


def _has_duplicates(values: list[str]) -> bool:
    return len(set(values)) != len(values)


def _is_increasing(values: list[Decimal]) -> bool:
    return all(low < high for low, high in pairwise(values))


# --- Pedido recebido do convidado ---------------------------------------------------------------------------------


def _check_plain_line(value: str) -> str:
    text = value.strip()
    if not text or not text.isprintable():
        code = "plain_text"
        raise PydanticCustomError(code, "Preencha este campo sem caracteres especiais invisíveis.")
    return text


def _check_cpf(value: SecretStr) -> SecretStr:
    if not is_valid_cpf(value.get_secret_value()):
        code = "cpf"
        raise PydanticCustomError(code, "CPF inválido. Confira os 11 números.")
    return value


def _check_card_number(value: SecretStr) -> SecretStr:
    if not is_valid_card_number(value.get_secret_value()):
        code = "card_number"
        raise PydanticCustomError(code, "Número de cartão inválido.")
    return value


def _check_cvv(value: SecretStr) -> SecretStr:
    digits = value.get_secret_value()
    if not (digits.isascii() and digits.isdigit() and len(digits) in {3, 4}):
        code = "cvv"
        raise PydanticCustomError(code, "Código de segurança inválido.")
    return value


PlainLine = Annotated[str, StringConstraints(min_length=1, max_length=100), AfterValidator(_check_plain_line)]
Email = Annotated[
    str,
    StringConstraints(
        max_length=254,
        pattern=r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?"
        r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$",
    ),
]
RawText = Annotated[str, StringConstraints(min_length=1, max_length=_RAW_TEXT_MAX)]


class LineInput(DomainModel):
    item_id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    amount: Annotated[Money, Field(ge=Decimal("0.01"))]


class Payer(DomainModel):
    full_name: PlainLine
    cpf: Annotated[SecretStr, Field(max_length=11), AfterValidator(_check_cpf)]
    email: Email


class PixPayment(DomainModel):
    method: Literal["pix"]


class Card(DomainModel):
    holder_name: PlainLine
    number: Annotated[SecretStr, Field(max_length=19), AfterValidator(_check_card_number)]
    expiry_month: Annotated[str, StringConstraints(pattern=r"^(?:0[1-9]|1[0-2])$")]
    expiry_year: Annotated[str, StringConstraints(pattern=r"^20[0-9]{2}$")]
    cvv: Annotated[SecretStr, Field(max_length=4), AfterValidator(_check_cvv)]

    @field_validator("expiry_year")
    @classmethod
    def _check_year(cls, value: str) -> str:
        if int(value) < datetime.now(UTC).year:
            raise _expired_card()
        return value

    @model_validator(mode="after")
    def _check_expiry(self) -> Self:
        if is_card_expired(month=int(self.expiry_month), year=int(self.expiry_year), now=datetime.now(UTC)):
            raise _expired_card()
        return self


def _expired_card() -> PydanticCustomError:
    return PydanticCustomError("card_expired", "Este cartão está vencido.")


class Billing(DomainModel):
    postal_code: Annotated[str, StringConstraints(pattern=r"^[0-9]{8}$")]
    address_number: Annotated[PlainLine, StringConstraints(max_length=10)]
    phone: Annotated[str, StringConstraints(pattern=r"^[0-9]{10,11}$")]


class CardPayment(DomainModel):
    method: Literal["credit_card"]
    installments: Annotated[int, Field(ge=1, le=MAX_INSTALLMENTS)] = 1
    card: Card
    billing: Billing


class PlaceOrder(DomainModel):
    immortal_tier: ImmortalTier = ImmortalTier.NONE
    message: RawText | None = None
    # Em branco vale como ausente, por isso não tem tamanho mínimo.
    nickname: Annotated[str, StringConstraints(max_length=_RAW_TEXT_MAX)] | None = None
    privacy_version: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    # O total que a tela mostrou. Se o preço de um recado mudou depois, o pedido é recusado, e não cobrado diferente.
    expected_total: Money | None = None
    lines: Annotated[tuple[LineInput, ...], Field(min_length=1, max_length=100)]
    payer: Payer
    payment: Annotated[PixPayment | CardPayment, Field(discriminator="method")]

    @field_validator("lines")
    @classmethod
    def _check_unique_items(cls, value: tuple[LineInput, ...]) -> tuple[LineInput, ...]:
        if _has_duplicates([line.item_id for line in value]):
            code = "duplicate_item"
            raise PydanticCustomError(code, "Cada presente só pode aparecer uma vez no pedido.")
        return value

    @property
    def method(self) -> PaymentMethod:
        return PaymentMethod(self.payment.method)

    @property
    def installments(self) -> int:
        return self.payment.installments if isinstance(self.payment, CardPayment) else 1


# --- Entidades ----------------------------------------------------------------------------------------------------


class OrderLine(DomainModel):
    item_id: str
    name: str
    amount: Money
    price: Money

    @property
    def overkill(self) -> bool:
        return self.amount > self.price


class PixCode(DomainModel):
    qr_code_base64: str
    copy_paste: str
    expires_at: datetime


class Order(DomainModel):
    id: OrderId
    status: OrderStatus
    charge_state: ChargeState
    nickname: str | None
    message: str | None
    immortal_tier: ImmortalTier
    lines: tuple[OrderLine, ...]
    gifts_total: Money
    immortal_total: Money
    method: PaymentMethod
    installments: int
    # Só ficam nulos depois da anonimização.
    payer_name: str | None
    payer_email: str | None
    gateway_payment_id: str | None = None
    gateway_installment_id: str | None = None
    pix: PixCode | None = None
    created_at: datetime
    paid_at: datetime | None = None
    # Nulos nos pedidos anteriores ao aceite dos Termos e da Política.
    privacy_version: str | None = None
    privacy_accepted_at: datetime | None = None
    anonymized_at: datetime | None = None

    @property
    def total(self) -> Decimal:
        return self.gifts_total + self.immortal_total

    @property
    def is_known_uncharged(self) -> bool:
        """Com certeza nada foi cobrado. Um webhook que pagou ou estornou o pedido desmente a recusa do gateway."""
        contradicted = self.status in {OrderStatus.PAID, OrderStatus.REFUNDED}
        return self.charge_state is ChargeState.NOT_CHARGED and not contradicted

    @property
    def lacks_pix_code(self) -> bool:
        """Falta o QR Code de uma cobrança Pix que existe ou pode existir."""
        return (
            self.method is PaymentMethod.PIX
            and self.pix is None
            and self.status is OrderStatus.PENDING
            and self.charge_state is not ChargeState.NOT_CHARGED
        )


class NewOrder(DomainModel):
    order: Order
    idempotency_key: UUID
    fingerprint: str
    token_hash: str


class Reservation(DomainModel):
    """Resultado de reservar a chave de idempotência: pedido novo ou o que já existia com ela."""

    order: Order
    fingerprint: str
    created: bool


class UnconfirmedOrder(DomainModel):
    """Pedido pendente que o gateway nunca confirmou ter registrado."""

    id: OrderId
    idempotency_key: UUID


class Charge(DomainModel):
    payment_id: str
    installment_id: str | None = None
    pix: PixCode | None = None


class PaymentCapabilities(DomainModel):
    methods: tuple[PaymentMethod, ...]
    min_charge: Money
    min_installment: Money
    max_installments: Annotated[int, Field(ge=1, le=MAX_INSTALLMENTS)]
    max_installments_other_brands: Annotated[int, Field(ge=1, le=MAX_INSTALLMENTS_OTHER_BRANDS)]
    sandbox: bool


class PaymentEvent(DomainModel):
    event_id: str
    type: str
    kind: PaymentEventKind
    payment_id: str | None = None
    installment_id: str | None = None
    order_id: OrderId | None = None
    value: Decimal | None = None


class MuralEntry(DomainModel):
    id: MuralEntryId
    nickname: str
    message: str
    item_names: tuple[str, ...]
    tier: ImmortalTier
    published_at: datetime


class AdminMuralEntry(MuralEntry):
    hidden: bool
    order_id: OrderId


class ItemTotal(DomainModel):
    item_id: str
    name: str
    total: Money
    contributions: int


class SalesSummary(DomainModel):
    paid_total: Money
    gifts_total: Money
    immortal_total: Money
    paid_orders: int
    pending_orders: int
    refunded_orders: int
    items: tuple[ItemTotal, ...]


class OutboxEmail(DomainModel):
    id: OutboxId
    order_id: OrderId
    kind: EmailKind
    attempts: int
    created_at: datetime


class EmailMessage(DomainModel):
    id: OutboxId
    kind: EmailKind
    to: tuple[str, ...]
    subject: str
    html: str
    text: str
