"""Salted scrypt passwords; no reversible password material is stored."""
import hashlib
import hmac
import re
import secrets

PREFIX = 'scrypt$131072$8$1$'
PATTERN = re.compile(r'scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{64}')


def validate_password(password):
    if not isinstance(password, str) or not 1 <= len(password) <= 256:
        raise ValueError('密码长度须为 1–256 个字符。')


def derive(password, salt):
    return hashlib.scrypt(password.encode('utf-8'), salt=bytes.fromhex(salt),
                          n=131072, r=8, p=1, dklen=32, maxmem=256 * 1024 * 1024).hex()


def hash_password(password):
    validate_password(password)
    salt = secrets.token_hex(16)
    return PREFIX + salt + '$' + derive(password, salt)


def verify_password(password, encoded):
    validate_password(password)
    valid = isinstance(encoded, str) and PATTERN.fullmatch(encoded)
    # Use the same work for an unknown username or an account without a password.
    salt, expected = encoded.rsplit('$', 2)[1:] if valid else ('0' * 32, '0' * 64)
    actual = derive(password, salt)
    return bool(valid and hmac.compare_digest(actual, expected))
