import hashlib


def hash_pin(pin: str) -> str:
    normalized = pin.strip()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def verify_pin(raw_pin: str, hashed_pin: str) -> bool:
    return hash_pin(raw_pin) == hashed_pin
