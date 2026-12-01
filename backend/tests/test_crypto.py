"""AES-256-GCM credential encryption: round-trip, AAD binding, key versioning."""

import base64

import pytest

from src.core.crypto import (
    CURRENT_KEY_VERSION,
    DecryptionError,
    InvalidMasterKeyError,
    decrypt,
    encrypt,
    load_master_key,
    provider_aad,
)

KEY = b"\x01" * 32
OTHER_KEY = b"\x02" * 32
SECRET = "sk-ant-api03-very-secret-value"
AAD = provider_aad("anthropic")


def test_round_trip() -> None:
    blob = encrypt(SECRET, aad=AAD, key=KEY)
    assert decrypt(blob, aad=AAD, keys={1: KEY}) == SECRET


def test_key_version_is_first_byte() -> None:
    assert CURRENT_KEY_VERSION == 1
    assert encrypt(SECRET, aad=AAD, key=KEY)[0] == 1


def test_nonce_is_random() -> None:
    assert encrypt(SECRET, aad=AAD, key=KEY) != encrypt(SECRET, aad=AAD, key=KEY)


def test_plaintext_not_in_blob() -> None:
    assert SECRET.encode() not in encrypt(SECRET, aad=AAD, key=KEY)


def test_provider_aad_format() -> None:
    assert provider_aad("openai") == "provider:openai"


def test_wrong_aad_fails() -> None:
    blob = encrypt(SECRET, aad=AAD, key=KEY)
    with pytest.raises(DecryptionError):
        decrypt(blob, aad=provider_aad("openai"), keys={1: KEY})


def test_wrong_key_fails() -> None:
    blob = encrypt(SECRET, aad=AAD, key=KEY)
    with pytest.raises(DecryptionError):
        decrypt(blob, aad=AAD, keys={1: OTHER_KEY})


def test_tampered_blob_fails() -> None:
    blob = bytearray(encrypt(SECRET, aad=AAD, key=KEY))
    blob[-1] ^= 0x01
    with pytest.raises(DecryptionError):
        decrypt(bytes(blob), aad=AAD, keys={1: KEY})


def test_unknown_version_fails() -> None:
    blob = encrypt(SECRET, aad=AAD, key=KEY, key_version=2)
    with pytest.raises(DecryptionError):
        decrypt(blob, aad=AAD, keys={1: KEY})


def test_other_version_decrypts_with_matching_key() -> None:
    blob = encrypt(SECRET, aad=AAD, key=OTHER_KEY, key_version=2)
    assert decrypt(blob, aad=AAD, keys={1: KEY, 2: OTHER_KEY}) == SECRET


@pytest.mark.parametrize("blob", [b"", b"\x01", b"\x01" + b"\x00" * 27])
def test_short_blob_fails(blob: bytes) -> None:
    with pytest.raises(DecryptionError):
        decrypt(blob, aad=AAD, keys={1: KEY})


def test_error_message_never_contains_input() -> None:
    blob = encrypt(SECRET, aad=AAD, key=KEY)
    with pytest.raises(DecryptionError) as exc:
        decrypt(blob, aad="provider:other", keys={1: KEY})
    assert str(exc.value) == "Credential cannot be decrypted"
    assert SECRET not in repr(exc.value)


def test_encrypt_rejects_bad_key_length() -> None:
    with pytest.raises(InvalidMasterKeyError):
        encrypt(SECRET, aad=AAD, key=b"short")


@pytest.mark.parametrize("version", [0, 256])
def test_encrypt_rejects_out_of_range_version(version: int) -> None:
    with pytest.raises(ValueError, match="key_version"):
        encrypt(SECRET, aad=AAD, key=KEY, key_version=version)


def test_load_master_key_accepts_32_bytes() -> None:
    assert load_master_key(base64.b64encode(KEY).decode()) == KEY


@pytest.mark.parametrize(
    "value",
    [
        "",
        "not base64!!",
        base64.b64encode(b"x" * 31).decode(),
        base64.b64encode(b"x" * 33).decode(),
    ],
)
def test_load_master_key_rejects_invalid(value: str) -> None:
    with pytest.raises(InvalidMasterKeyError):
        load_master_key(value)
