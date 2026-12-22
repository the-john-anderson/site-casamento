"""PNG determinístico com cara de QR Code para o gateway mock. Não codifica nada e não pode ser pago."""

import base64
import hashlib
import struct
import zlib
from typing import Final

_MODULES: Final = 29
_QUIET_ZONE: Final = 4
_SCALE: Final = 6
_FINDER: Final = 7
_PNG_SIGNATURE: Final = b"\x89PNG\r\n\x1a\n"


def placeholder_qr_base64(seed: str) -> str:
    bits = _seed_bits(seed)
    size = (_MODULES + 2 * _QUIET_ZONE) * _SCALE
    rows = bytearray()
    for y in range(size):
        row = [_is_dark(x // _SCALE - _QUIET_ZONE, y // _SCALE - _QUIET_ZONE, bits) for x in range(size)]
        rows += b"\x00" + bytes(0 if dark else 255 for dark in row)
    header = struct.pack(">IIBBBBB", size, size, 8, 0, 0, 0, 0)
    chunks = _chunk(b"IHDR", header) + _chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + _chunk(b"IEND", b"")
    return base64.b64encode(_PNG_SIGNATURE + chunks).decode()


def _seed_bits(seed: str) -> int:
    return int.from_bytes(hashlib.shake_256(seed.encode()).digest(_MODULES * _MODULES // 8 + 1))


def _is_dark(x: int, y: int, bits: int) -> bool:
    if not (0 <= x < _MODULES and 0 <= y < _MODULES):
        return False
    far = _MODULES - _FINDER
    for corner_x, corner_y in ((0, 0), (far, 0), (0, far)):
        dx, dy = x - corner_x, y - corner_y
        if -1 <= dx <= _FINDER and -1 <= dy <= _FINDER:
            ring = max(abs(dx - 3), abs(dy - 3))
            return ring in {0, 1, 3}
    return bool(bits >> (y * _MODULES + x) & 1)


def _chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
