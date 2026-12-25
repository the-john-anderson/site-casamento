"""Textos dos e-mails, em tom sóbrio. Tudo que vem do convidado passa por escape antes de entrar no HTML."""

import re
from html import escape
from typing import TYPE_CHECKING, Final, NamedTuple

from app.domain.models import (
    ANONYMOUS_NICKNAME,
    EmailKind,
    EmailMessage,
    ImmortalTier,
    Order,
    OutboxEmail,
    PaymentMethod,
)
from app.domain.moderation import contains_link
from app.domain.money import format_money
from app.infra.payments.dates import SAO_PAULO

if TYPE_CHECKING:
    from decimal import Decimal

_SYMBOLIC: Final = (
    "Este recibo confirma uma contribuição simbólica em dinheiro para John & Laila. Os presentes da lista são "
    "ilustrativos: não há venda nem entrega de produtos."
)
_NOT_FISCAL: Final = "Este recibo não é documento fiscal."
_MODERATION: Final = "Para ocultar o recado do mural, use o painel /admin."
_ANONYMIZED: Final = "Um presente foi confirmado. Os dados pessoais deste pedido já tinham sido apagados."
_NAME_WITH_LINK: Final = "Alguém que pôs um endereço de site no lugar do nome"
_SIGNATURE: Final = "John & Laila, 29 de maio de 2027"
_TIER_NAMES: Final = {
    ImmortalTier.COMMON: "Recado Comum",
    ImmortalTier.GOLD: "Recado Imortal Dourado",
    ImmortalTier.LEGENDARY: "Modo Lendário",
}
_URL: Final = re.compile(r"https?://\S+")

type Row = tuple[str, str]


class _Letter(NamedTuple):
    subject: str
    title: str
    intro: list[str]
    rows: list[Row]
    notes: tuple[str, ...]


class ThemedEmailComposer:
    def __init__(
        self, *, couple_emails: tuple[str, ...], site_url: str | None = None, contact_email: str | None = None
    ) -> None:
        self._couple_emails: tuple[str, ...] = couple_emails
        self._receipt_notes: tuple[str, ...] = (_SYMBOLIC, _NOT_FISCAL, *_contact_notes(site_url, contact_email))

    def compose(self, email: OutboxEmail, order: Order) -> EmailMessage | None:
        if email.kind is EmailKind.GUEST_RECEIPT:
            return _receipt(email, order, self._receipt_notes)
        return _couple_alert(email, order, self._couple_emails) if self._couple_emails else None


def _contact_notes(site_url: str | None, contact_email: str | None) -> list[str]:
    notes: list[str] = []
    if contact_email is not None:
        notes.append(f"Dúvidas sobre o pagamento ou sobre os seus dados pessoais: {contact_email}")
    if site_url is not None:
        notes.append(f"Política de Privacidade: {site_url}/privacidade")
    return notes


def _receipt(email: OutboxEmail, order: Order, notes: tuple[str, ...]) -> EmailMessage | None:
    if order.payer_name is None or order.payer_email is None:
        return None
    greeting = "Olá." if contains_link(order.payer_name) else f"Olá, {order.payer_name}."
    intro = [greeting, "O seu pagamento foi confirmado. Obrigado pelo presente."]
    if order.message is not None:
        intro.append(f"O seu recado foi publicado no mural do site com a assinatura {_signature(order)}.")
    letter = _Letter("Recibo do seu presente para John & Laila", "Recibo", intro, _rows(order), notes)
    return _message(email, (order.payer_email,), letter)


def _couple_alert(email: OutboxEmail, order: Order, recipients: tuple[str, ...]) -> EmailMessage:
    subject = f"Novo presente: {_brl(order.total)}"
    if order.payer_name is None:
        intro = [_ANONYMIZED]
    else:
        # O nome não passa pela moderação do mural, e o recibo vai para um endereço que ninguém conferiu.
        payer = _NAME_WITH_LINK if contains_link(order.payer_name) else order.payer_name
        subject += f" de {order.nickname or payer}"
        intro = [f"{payer} enviou um presente para vocês."]
    rows = _rows(order)
    if order.message is None:
        return _message(email, recipients, _Letter(subject, "Novo presente", intro, rows, ()))
    rows += [("Recado", order.message), ("Assinatura no mural", _signature(order))]
    return _message(email, recipients, _Letter(subject, "Novo presente", intro, rows, (_MODERATION,)))


def _signature(order: Order) -> str:
    return order.nickname or ANONYMOUS_NICKNAME


def _rows(order: Order) -> list[Row]:
    rows = [(line.name, _brl(line.amount)) for line in order.lines]
    if order.immortal_tier in _TIER_NAMES:
        rows.append((_TIER_NAMES[order.immortal_tier], _brl(order.immortal_total)))
    return [*rows, ("Total", _brl(order.total)), ("Pagamento", _payment_label(order)), ("Pedido", str(order.id))]


def _payment_label(order: Order) -> str:
    if order.method is PaymentMethod.PIX:
        label = "Pix"
    elif order.installments > 1:
        label = f"Cartão de crédito em {order.installments}x"
    else:
        label = "Cartão de crédito à vista"
    paid_at = order.paid_at.astimezone(SAO_PAULO).strftime("%d/%m/%Y às %H:%M") if order.paid_at else ""
    return f"{label}, {paid_at}" if paid_at else label


def _brl(value: Decimal) -> str:
    whole, cents = format_money(value).split(".")
    return f"R$ {int(whole):,}".replace(",", ".") + f",{cents}"


def _message(email: OutboxEmail, recipients: tuple[str, ...], letter: _Letter) -> EmailMessage:
    return EmailMessage(
        id=email.id,
        kind=email.kind,
        to=recipients,
        subject=letter.subject,
        html=_html(letter),
        text=_text(letter),
    )


def _text(letter: _Letter) -> str:
    details = [f"{label}: {value}" for label, value in letter.rows]
    blocks = ([letter.title.upper()], letter.intro, details, letter.notes, [_SIGNATURE])
    return "\n\n".join("\n".join(block) for block in blocks if block)


def _html(letter: _Letter) -> str:
    paragraphs = "".join(f"<p>{escape(line)}</p>" for line in letter.intro)
    table = "".join(
        f'<tr><td style="padding:6px 12px 6px 0;vertical-align:top">{escape(label)}</td>'
        f'<td style="padding:6px 0;vertical-align:top"><strong>{_multiline(value)}</strong></td></tr>'
        for label, value in letter.rows
    )
    small_print = "".join(f'<p style="font-size:14px">{_linked(note)}</p>' for note in letter.notes)
    return (
        '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width"></head>'
        '<body style="margin:0;padding:24px;background:#f4f2f8;color:#2b2140;font-family:Verdana,sans-serif">'
        '<div style="max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:2px solid #2b2140">'
        f'<h1 style="margin-top:0;font-size:20px">{escape(letter.title)}</h1>{paragraphs}'
        f'<table role="presentation" style="border-collapse:collapse">{table}</table>'
        f"{small_print}<p>{escape(_SIGNATURE)}</p>"
        "</div></body></html>"
    )


def _multiline(value: str) -> str:
    return escape(value).replace("\n", "<br>")


def _linked(note: str) -> str:
    """Só para as notas, que são textos nossos: um endereço escrito pelo convidado nunca vira link."""
    return _URL.sub(r'<a href="\g<0>">\g<0></a>', escape(note))
