"""Formatos de saída da API (docs/API_CONTRACT.md)."""

from datetime import datetime
from typing import TYPE_CHECKING, Self
from uuid import UUID

from app.domain.models import (
    AdminMuralEntry,
    Catalog,
    CatalogItem,
    Category,
    Chip,
    DomainModel,
    ImmortalOffer,
    ImmortalTier,
    MuralEntry,
    Order,
    OrderStatus,
    PaymentCapabilities,
    PaymentMethod,
    PixCode,
)
from app.domain.money import Money
from app.domain.pricing import percent_of

if TYPE_CHECKING:
    from app.application.admin import OrderPage
    from app.application.checkout import OrderLimits
    from app.application.mural import AdminMuralPage, MuralPage


class Status(DomainModel):
    status: str


class Received(DomainModel):
    received: bool = True


class Limits(DomainModel):
    message_max_length: int
    nickname_max_length: int
    max_lines: int
    max_order_total: Money


class CatalogView(DomainModel):
    categories: tuple[Category, ...]
    items: tuple[CatalogItem, ...]
    chips: tuple[Chip, ...]
    default_percent: int
    immortal_tiers: tuple[ImmortalOffer, ...]
    limits: Limits
    payment: PaymentCapabilities

    @classmethod
    def build(cls, catalog: Catalog, limits: OrderLimits, capabilities: PaymentCapabilities) -> Self:
        return cls(
            categories=catalog.categories,
            items=catalog.items,
            chips=catalog.chips,
            default_percent=catalog.default_percent,
            immortal_tiers=catalog.immortal_tiers,
            limits=Limits(
                message_max_length=limits.message_max_length,
                nickname_max_length=limits.nickname_max_length,
                max_lines=limits.max_lines,
                max_order_total=limits.max_order_total,
            ),
            payment=capabilities,
        )


class OrderLineView(DomainModel):
    item_id: str
    name: str
    amount: Money
    overkill: bool


class OrderView(DomainModel):
    id: UUID
    status: OrderStatus
    total: Money
    gifts_total: Money
    immortal_total: Money
    method: PaymentMethod
    installments: int
    lines: tuple[OrderLineView, ...]
    immortal_tier: ImmortalTier
    pix: PixCode | None
    created_at: datetime
    paid_at: datetime | None

    @classmethod
    def build(cls, order: Order) -> Self:
        return cls(
            id=order.id,
            status=order.status,
            total=order.total,
            gifts_total=order.gifts_total,
            immortal_total=order.immortal_total,
            method=order.method,
            installments=order.installments,
            lines=tuple(
                OrderLineView(item_id=line.item_id, name=line.name, amount=line.amount, overkill=line.overkill)
                for line in order.lines
            ),
            immortal_tier=order.immortal_tier,
            pix=order.pix if order.status is OrderStatus.PENDING else None,
            created_at=order.created_at,
            paid_at=order.paid_at,
        )


class MuralView(DomainModel):
    hall_of_fame: tuple[MuralEntry, ...]
    entries: tuple[MuralEntry, ...]
    next_before: UUID | None

    @classmethod
    def build(cls, page: MuralPage) -> Self:
        return cls(hall_of_fame=page.hall_of_fame, entries=page.entries, next_before=page.next_before)


class AdminOrderLineView(DomainModel):
    item_id: str
    name: str
    amount: Money
    percent: str


class AdminOrderView(DomainModel):
    id: UUID
    status: OrderStatus
    nickname: str | None
    payer_name: str | None
    payer_email: str | None
    message: str | None
    immortal_tier: ImmortalTier
    total: Money
    method: PaymentMethod
    installments: int
    lines: tuple[AdminOrderLineView, ...]
    created_at: datetime
    paid_at: datetime | None
    privacy_version: str | None
    privacy_accepted_at: datetime | None
    anonymized_at: datetime | None

    @classmethod
    def build(cls, order: Order) -> Self:
        return cls(
            id=order.id,
            status=order.status,
            nickname=order.nickname,
            payer_name=order.payer_name,
            payer_email=order.payer_email,
            message=order.message,
            immortal_tier=order.immortal_tier,
            total=order.total,
            method=order.method,
            installments=order.installments,
            lines=tuple(
                AdminOrderLineView(
                    item_id=line.item_id,
                    name=line.name,
                    amount=line.amount,
                    percent=f"{percent_of(line.amount, line.price):.2f}",
                )
                for line in order.lines
            ),
            created_at=order.created_at,
            paid_at=order.paid_at,
            privacy_version=order.privacy_version,
            privacy_accepted_at=order.privacy_accepted_at,
            anonymized_at=order.anonymized_at,
        )


class AdminOrdersView(DomainModel):
    orders: tuple[AdminOrderView, ...]
    next_before: UUID | None

    @classmethod
    def build(cls, page: OrderPage) -> Self:
        return cls(orders=tuple(AdminOrderView.build(order) for order in page.orders), next_before=page.next_before)


class AdminMuralView(DomainModel):
    entries: tuple[AdminMuralEntry, ...]
    next_before: UUID | None

    @classmethod
    def build(cls, page: AdminMuralPage) -> Self:
        return cls(entries=page.entries, next_before=page.next_before)


class HideEntry(DomainModel):
    hidden: bool
