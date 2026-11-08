"""The gateway's TLS identity (CC-2): its own P-256 CA, the leaf that CA signs for hera's two addresses, and the pin
that the app keeps for the leaf.

The certificates carry CC-2's extensions, which include everything the strict verification of Python 3.13 and later
asks for. That verification is `ssl.create_default_context(cafile=ca.pem)`, which Home Assistant's `rest_command`
uses with `verify_ssl` true. The CA has BasicConstraints with path length 0, KeyUsage (keyCertSign, cRLSign) and a
SubjectKeyIdentifier. The leaf has the subject CN=hera, BasicConstraints, an AuthorityKeyIdentifier from the CA's
SubjectKeyIdentifier, its own SubjectKeyIdentifier, KeyUsage (digitalSignature), ExtendedKeyUsage (serverAuth) and
the two addresses as IP SANs. BasicConstraints and KeyUsage are critical and the rest are not: RFC 5280 requires
the first of the CA and advises the second.

The files sit in `tls/`, a directory of mode 0700, and each is mode 0600: `ca.pem`, `ca.key` (the CA's key, which
never leaves `tls/`), `leaf.pem` and `leaf.key`.
"""
import hashlib
import ipaddress
import os
import socket
import ssl
import tempfile
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import (Encoding, NoEncryption, PrivateFormat, PublicFormat,
                                                          load_pem_private_key)
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

# CC-2: a P-256 key's DER SubjectPublicKeyInfo up to its point (the SEQUENCE, the algorithm and the BIT STRING's head)
SPKI_PREFIX = bytes.fromhex("3059301306072a8648ce3d020106082a8648ce3d030107034200")
LEAF_NAME = "hera"  # the leaf's subject, CN=hera (CC-2)
BACKDATE = timedelta(days=1)  # a certificate is valid from a day before it is made...
LIFETIME = timedelta(days=3650)  # ...for 3,650 days


@dataclass(frozen=True)
class TlsPaths:
    ca: Path  # ca.pem, the certificate Home Assistant trusts
    leaf: Path  # leaf.pem, the certificate the listeners present
    key: Path  # leaf.key, the leaf's private key


def spki_pin(point: bytes) -> str:
    """CC-2's pin of a P-256 public key given as its 65-byte uncompressed point: the SHA-256, in lowercase hex, of its
    DER SubjectPublicKeyInfo, which is the fixed 26-byte prefix followed by the point."""
    return hashlib.sha256(SPKI_PREFIX + point).hexdigest()


def leaf_pin(paths: TlsPaths) -> str:
    """The pin of the leaf the gateway presents, from the point in `leaf.pem`."""
    public_key = x509.load_pem_x509_certificate(paths.leaf.read_bytes()).public_key()
    return spki_pin(public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint))


def server_context(paths: TlsPaths) -> ssl.SSLContext:
    """A server context that speaks TLS 1.3 and no other version, and presents the leaf."""
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_3
    ctx.maximum_version = ssl.TLSVersion.TLSv1_3
    ctx.load_cert_chain(paths.leaf, paths.key)
    return ctx


def ensure_tls(tls_dir: Path, addresses: tuple[str, str], now: float) -> TlsPaths:
    """Make the TLS identity in `tls_dir` where it is missing, bring the leaf up to date with `addresses` (hera's LAN
    and WireGuard addresses), and return its paths. The directory's parent must exist; the directory is made mode
    0700, whatever mode it had, and each file in it is mode 0600.

    A key is made once and never replaced. A certificate is issued again, valid from a day before `now` for 3,650
    days, when it no longer matches its key, and the leaf also when its CA is not the one in `ca.pem` or its
    addresses are not `addresses`, in whatever order. So a changed address keeps the leaf's key, and with it the pin
    and every pairing; a new CA key keeps the pin too, though Home Assistant must then trust the new `ca.pem`; only
    a new leaf key changes the pin, and a new leaf means pairing again."""
    tls_dir.mkdir(mode=0o700, exist_ok=True)
    tls_dir.chmod(0o700)
    paths = TlsPaths(ca=tls_dir / "ca.pem", leaf=tls_dir / "leaf.pem", key=tls_dir / "leaf.key")
    ca_key, leaf_key = _key(tls_dir / "ca.key"), _key(paths.key)
    ca = _certificate(paths.ca)
    if ca is None or ca.public_key() != ca_key.public_key():
        ca = _issue_ca(ca_key, now)
        _replace(paths.ca, ca.public_bytes(Encoding.PEM))
    leaf = _certificate(paths.leaf)
    if leaf is None or not _leaf_matches(leaf, ca, leaf_key, addresses):
        _replace(paths.leaf, _issue_leaf(ca, ca_key, leaf_key, addresses, now).public_bytes(Encoding.PEM))
    return paths


def _key(path: Path) -> ec.EllipticCurvePrivateKey:
    # Created exclusively, so that of two processes starting at once, both keep the key the first one wrote.
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        pass
    else:
        with os.fdopen(fd, "wb") as f:
            f.write(ec.generate_private_key(ec.SECP256R1()).private_bytes(
                Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()))
    return load_pem_private_key(path.read_bytes(), password=None)


def _certificate(path: Path) -> x509.Certificate | None:
    return x509.load_pem_x509_certificate(path.read_bytes()) if path.exists() else None


def _replace(path: Path, data: bytes) -> None:
    # Written whole beside `path`, mode 0600, then renamed over it, so that a reader finds the old file or the new.
    fd, temp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(temp, path)
    except BaseException:
        os.unlink(temp)
        raise


def _ip_sans(addresses: tuple[str, str]) -> list[x509.IPAddress]:
    return [x509.IPAddress(ipaddress.IPv4Address(address)) for address in addresses]


def _leaf_matches(leaf: x509.Certificate, ca: x509.Certificate, key: ec.EllipticCurvePrivateKey,
                  addresses: tuple[str, str]) -> bool:
    try:
        leaf.verify_directly_issued_by(ca)
    except (ValueError, InvalidSignature):  # another CA's name or signature
        return False
    names = leaf.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    return leaf.public_key() == key.public_key() and set(names) == set(_ip_sans(addresses))


def _builder(subject: x509.Name, issuer: x509.Name, public_key: ec.EllipticCurvePublicKey,
             now: float) -> x509.CertificateBuilder:
    start = datetime.fromtimestamp(now, UTC) - BACKDATE
    return (x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).public_key(public_key)
            .serial_number(x509.random_serial_number()).not_valid_before(start).not_valid_after(start + LIFETIME))


def _issue_ca(key: ec.EllipticCurvePrivateKey, now: float) -> x509.Certificate:
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, f"agent-inbox CA {socket.gethostname()}")])
    return (_builder(name, name, key.public_key(), now)
            .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=False, content_commitment=False, key_encipherment=False,
                                         data_encipherment=False, key_agreement=False, key_cert_sign=True,
                                         crl_sign=True, encipher_only=False, decipher_only=False), critical=True)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .sign(key, hashes.SHA256()))


def _issue_leaf(ca: x509.Certificate, ca_key: ec.EllipticCurvePrivateKey, key: ec.EllipticCurvePrivateKey,
                addresses: tuple[str, str], now: float) -> x509.Certificate:
    ca_ski = ca.extensions.get_extension_for_class(x509.SubjectKeyIdentifier).value
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, LEAF_NAME)])
    return (_builder(name, ca.subject, key.public_key(), now)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=True, content_commitment=False, key_encipherment=False,
                                         data_encipherment=False, key_agreement=False, key_cert_sign=False,
                                         crl_sign=False, encipher_only=False, decipher_only=False), critical=True)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .add_extension(x509.SubjectAlternativeName(_ip_sans(addresses)), critical=False)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_subject_key_identifier(ca_ski), critical=False)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .sign(ca_key, hashes.SHA256()))
