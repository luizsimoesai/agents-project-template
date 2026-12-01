"""AES-256-GCM encryption for provider credentials stored in the database.

Blob layout: ``version (1 byte) || nonce (12 bytes) || ciphertext + tag``.

* ``version`` identifies which master key encrypted the value. It is always
  1 today; storing it lets key rotation be added later without a migration.
* ``nonce`` is random per value (``os.urandom``), never reused.
* The associated data (AAD) binds a ciphertext to its row — e.g.
  ``provider:anthropic`` — so a blob copied to another provider's row fails
  to decrypt instead of silently yielding the wrong key.

This module is pure: no settings, no I/O beyond ``os.urandom``. Error
messages never include the plaintext, the blob or the key.
"""

from __future__ import annotations

import base64
import binascii
import os
from collections.abc import Mapping

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

CURRENT_KEY_VERSION = 1
_KEY_BYTES = 32
_NONCE_BYTES = 12
_TAG_BYTES = 16
_MAX_VERSION = 255


class DecryptionError(Exception):
    """The value cannot be decrypted (wrong key, wrong AAD, tampered, unknown)."""

    def __init__(self) -> None:
        super().__init__("Credential cannot be decrypted")


class InvalidMasterKeyError(ValueError):
    """SECRETS_ENCRYPTION_KEY is missing, not base64, or not 32 bytes."""


def provider_aad(provider: str) -> str:
    return f"provider:{provider}"


def load_master_key(b64: str) -> bytes:
    try:
        raw = base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError) as err:
        raise InvalidMasterKeyError("SECRETS_ENCRYPTION_KEY is not base64") from err
    if len(raw) != _KEY_BYTES:
        raise InvalidMasterKeyError("SECRETS_ENCRYPTION_KEY must decode to 32 bytes")
    return raw


def encrypt(
    plaintext: str,
    *,
    aad: str,
    key: bytes,
    key_version: int = CURRENT_KEY_VERSION,
) -> bytes:
    if len(key) != _KEY_BYTES:
        raise InvalidMasterKeyError("Encryption key must be 32 bytes")
    if not 1 <= key_version <= _MAX_VERSION:
        raise ValueError("key_version must be between 1 and 255")
    nonce = os.urandom(_NONCE_BYTES)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext.encode(), aad.encode())
    return bytes([key_version]) + nonce + ciphertext


def decrypt(blob: bytes, *, aad: str, keys: Mapping[int, bytes]) -> str:
    if len(blob) < 1 + _NONCE_BYTES + _TAG_BYTES:
        raise DecryptionError
    key = keys.get(blob[0])
    if key is None:
        raise DecryptionError
    nonce = blob[1 : 1 + _NONCE_BYTES]
    try:
        plaintext = AESGCM(key).decrypt(nonce, blob[1 + _NONCE_BYTES :], aad.encode())
    except (InvalidTag, ValueError):
        raise DecryptionError from None
    return plaintext.decode()
