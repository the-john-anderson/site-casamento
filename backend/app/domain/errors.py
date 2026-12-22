"""Erros de negócio. A API os converte para RFC 9457; o texto de `detail` pode ser lido pelo convidado."""

from typing import ClassVar, NamedTuple


class FieldError(NamedTuple):
    field: str
    message: str


class DomainError(Exception):
    slug: ClassVar[str] = "internal"
    default_detail: ClassVar[str] = "Algo deu errado do nosso lado. Tente de novo em instantes."

    def __init__(self, detail: str | None = None, *, errors: tuple[FieldError, ...] = ()) -> None:
        self.detail: str = detail or self.default_detail
        self.errors: tuple[FieldError, ...] = errors
        # Só é `True` com a certeza de que nem este envio nem o pedido da chave foram cobrados. `False` é "não se sabe".
        self.not_charged: bool = False
        super().__init__(self.detail)


class InvalidInputError(DomainError):
    slug: ClassVar[str] = "validation"
    default_detail: ClassVar[str] = "Alguns campos precisam de atenção."


class UnknownItemError(DomainError):
    slug: ClassVar[str] = "unknown-item"
    default_detail: ClassVar[str] = "Um dos itens da Mochila não existe mais na lojinha."


class MessageRejectedError(DomainError):
    slug: ClassVar[str] = "message-rejected"
    default_detail: ClassVar[str] = "Esse recado não passou pelo filtro. Vale zoeira, mas respeite a avó."


class ImmortalNeedsMessageError(DomainError):
    slug: ClassVar[str] = "immortal-needs-message"
    default_detail: ClassVar[str] = "Para imortalizar um recado, primeiro escreva o recado."


class BelowFloorError(DomainError):
    slug: ClassVar[str] = "below-floor"
    default_detail: ClassVar[str] = "O valor total está abaixo do mínimo aceito pelo meio de pagamento."


class AboveLimitError(DomainError):
    slug: ClassVar[str] = "above-limit"
    default_detail: ClassVar[str] = "O valor total passou do limite por pedido."


class InstallmentsInvalidError(DomainError):
    slug: ClassVar[str] = "installments-invalid"
    default_detail: ClassVar[str] = "Esse parcelamento não está disponível para o valor escolhido."


class IdempotencyKeyMissingError(DomainError):
    slug: ClassVar[str] = "idempotency-key-missing"
    default_detail: ClassVar[str] = "Envie o cabeçalho Idempotency-Key com um UUID."


class IdempotencyConflictError(DomainError):
    slug: ClassVar[str] = "idempotency-conflict"
    default_detail: ClassVar[str] = "Este pedido já foi enviado com outros dados. Comece um novo pedido."


class PaymentDeclinedError(DomainError):
    """O gateway recusou e nada foi cobrado."""

    slug: ClassVar[str] = "payment-declined"
    default_detail: ClassVar[str] = "O cartão foi recusado. Confira os dados ou tente outro cartão, ou o Pix."


class PayerRejectedError(PaymentDeclinedError):
    """O gateway recusou os dados do pagador antes de receber qualquer cobrança."""


class PaymentUnavailableError(DomainError):
    """O gateway falhou. `charge_possible` diz se a cobrança pode ter sido criada mesmo assim."""

    slug: ClassVar[str] = "payment-unavailable"
    default_detail: ClassVar[str] = "O caixa da lojinha está fora do ar. Tente de novo em alguns minutos."

    def __init__(self, detail: str | None = None, *, charge_possible: bool = False) -> None:
        super().__init__(detail)
        self.charge_possible: bool = charge_possible


class PaymentAmbiguousError(DomainError):
    """O gateway não respondeu a tempo: não se sabe se houve cobrança, então nunca se cobra de novo."""

    slug: ClassVar[str] = "payment-unavailable"
    default_detail: ClassVar[str] = "Ainda estamos confirmando o pagamento com o banco."


class RateLimitedError(DomainError):
    slug: ClassVar[str] = "rate-limited"
    default_detail: ClassVar[str] = "Calma, treinador! Muitas tentativas seguidas. Espere um pouco e tente de novo."

    def __init__(self, detail: str | None = None, *, retry_after: int = 60, not_charged: bool = False) -> None:
        super().__init__(detail)
        self.retry_after: int = retry_after
        self.not_charged: bool = not_charged


class PayloadTooLargeError(DomainError):
    slug: ClassVar[str] = "payload-too-large"
    default_detail: ClassVar[str] = "A Mochila está pesada demais: o pedido passou do tamanho permitido."


class NotFoundError(DomainError):
    slug: ClassVar[str] = "not-found"
    default_detail: ClassVar[str] = "Não encontramos o que você procura."


class UnauthorizedError(DomainError):
    slug: ClassVar[str] = "unauthorized"
    default_detail: ClassVar[str] = "Acesso não autorizado."


class ForbiddenError(DomainError):
    slug: ClassVar[str] = "forbidden"
    default_detail: ClassVar[str] = "Você não tem permissão para entrar aqui."


class EmailDeliveryError(Exception):
    def __init__(self, reason: str, *, retryable: bool) -> None:
        super().__init__(reason)
        self.reason: str = reason
        self.retryable: bool = retryable


class StorageError(Exception):
    """Falha do banco, sem detalhes de SQL nem valores."""
