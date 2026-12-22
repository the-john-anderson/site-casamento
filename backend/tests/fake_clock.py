from dataclasses import dataclass


@dataclass
class FakeClock:
    """Relógio monotônico que só anda quando o teste manda."""

    now: float = 1000.0

    def __call__(self) -> float:
        return self.now
