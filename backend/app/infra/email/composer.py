"""Textos dos e-mails. Tudo que vem do convidado passa por escape antes de entrar no HTML."""

from html import escape
from typing import TYPE_CHECKING, Final

from app.domain.models import EmailKind, EmailMessage, ImmortalTier, Order, OutboxEmail, PaymentMethod
from app.domain.money import format_money
from app.infra.payments.dates import SAO_PAULO

if TYPE_CHECKING:
    from collections.abc import Iterable
    from decimal import Decimal

_DISCLAIMER: Final = "Esta é uma nota de brincadeira, sem nenhum valor fiscal. O carinho, esse sim, é 100% verdadeiro."
_SIGNATURE: Final = "John & Laila, 29 de maio de 2027"
_TIER_NAMES: Final = {
    ImmortalTier.GOLD: "Recado Imortal Dourado",
    ImmortalTier.LEGENDARY: "Modo Lendário",
}

type Row = tuple[str, str]


class ThemedEmailComposer:
    def __init__(self, *, couple_emails: tuple[str, ...]) -> None:
        self._couple_emails: tuple[str, ...] = couple_emails

    def compose(self, email: OutboxEmail, order: Order) -> EmailMessage | None:
        if email.kind is EmailKind.GUEST_RECEIPT:
            return _receipt(email, order)
        return _couple_alert(email, order, self._couple_emails) if self._couple_emails else None


def _receipt(email: OutboxEmail, order: Order) -> EmailMessage:
    intro = [
        f"Obrigado, {order.payer_name}!",
        "O pagamento foi confirmado e a sua Mochila já chegou para John & Laila.",
    ]
    if order.message is not None:
        intro.append("O seu recado também já está no mural da lojinha.")
    rows = [*_order_rows(order), ("Pagamento", _payment_label(order)), ("Pedido", str(order.id))]
    return EmailMessage(
        id=email.id,
        kind=email.kind,
        to=(order.payer_email,),
        subject="Nota Fiscal da Poké Mart: seu presente chegou!",
        html=_html("Nota Fiscal da Poké Mart", intro, rows, _DISCLAIMER),
        text=_text("NOTA FISCAL DA POKÉ MART", intro, rows, _DISCLAIMER),
    )


def _couple_alert(email: OutboxEmail, order: Order, recipients: tuple[str, ...]) -> EmailMessage:
    intro = [f"{order.nickname} ({order.payer_name}) acabou de fechar uma Mochila na lojinha."]
    rows = [*_order_rows(order), ("Pagamento", _payment_label(order))]
    if order.message is not None:
        rows.append(("Recado", order.message))
    footer = "Para ocultar o recado do mural, use o painel /admin."
    return EmailMessage(
        id=email.id,
        kind=email.kind,
        to=recipients,
        subject=f"Presente novo: {_brl(order.total)} de {order.nickname}",
        html=_html("Um presente selvagem apareceu!", intro, rows, footer),
        text=_text("UM PRESENTE SELVAGEM APARECEU!", intro, rows, footer),
    )


def _order_rows(order: Order) -> list[Row]:
    rows = [(line.name, _brl(line.amount)) for line in order.lines]
    if order.immortal_tier in _TIER_NAMES:
        rows.append((_TIER_NAMES[order.immortal_tier], _brl(order.immortal_total)))
    rows.append(("Total", _brl(order.total)))
    return rows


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


def _text(title: str, intro: Iterable[str], rows: Iterable[Row], footer: str) -> str:
    details = [f"{label}: {value}" for label, value in rows]
    return "\n".join([title, "", *intro, "", *details, "", footer, "", _SIGNATURE])


def _html(title: str, intro: Iterable[str], rows: Iterable[Row], footer: str) -> str:
    paragraphs = "".join(f"<p>{escape(line)}</p>" for line in intro)
    table = "".join(
        f'<tr><td style="padding:6px 12px 6px 0;vertical-align:top">{escape(label)}</td>'
        f'<td style="padding:6px 0"><strong>{_multiline(value)}</strong></td></tr>'
        for label, value in rows
    )
    return (
        '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width"></head>'
        '<body style="margin:0;padding:24px;background:#fdf6e3;color:#2b2140;font-family:Verdana,sans-serif">'
        '<div style="max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:4px solid #2b2140">'
        f'<h1 style="margin-top:0;font-size:20px">{escape(title)}</h1>{paragraphs}'
        f'<table role="presentation" style="border-collapse:collapse">{table}</table>'
        f'<p style="font-size:12px">{escape(footer)}</p><p>{escape(_SIGNATURE)}</p>'
        "</div></body></html>"
    )


def _multiline(value: str) -> str:
    return escape(value).replace("\n", "<br>")
