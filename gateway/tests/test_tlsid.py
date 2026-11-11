# gateway/tests/test_tlsid.py
import ssl, stat
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import ec
from agent_inbox.tlsid import ensure_tls, spki_pin, leaf_pin, server_context
import ipaddress, socket, threading, time
from datetime import UTC, datetime, timedelta
from cryptography.hazmat.primitives import serialization
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

ADDRS = ("192.168.1.20", "10.6.0.1")
T0 = 1794090000.0

def sans(paths):
    leaf = x509.load_pem_x509_certificate(paths.leaf.read_bytes())
    return sorted(str(a) for a in leaf.extensions.get_extension_for_class(
        x509.SubjectAlternativeName).value.get_values_for_type(x509.IPAddress))

def test_pin_vector_p1():
    point = bytes.fromhex("045ecbe4d1a6330a44c8f7ef951d4bf165e6c6b721efada985fb41661bc6e7fd6c"
                          "8734640c4998ff7e374b06ce1a64a2ecd82ab036384fb83d9a79b127a27d5032")
    assert spki_pin(point) == "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"

def test_ensure_tls_makes_a_p256_ca_and_leaf_once(tmp_path):
    paths = ensure_tls(tmp_path / "tls", ADDRS, T0)
    leaf = x509.load_pem_x509_certificate(paths.leaf.read_bytes())
    ca = x509.load_pem_x509_certificate(paths.ca.read_bytes())
    leaf.verify_directly_issued_by(ca)
    assert isinstance(leaf.public_key().curve, ec.SECP256R1) and sans(paths) == ["10.6.0.1", "192.168.1.20"]
    assert stat.S_IMODE(paths.key.stat().st_mode) == 0o600
    assert stat.S_IMODE((tmp_path / "tls").stat().st_mode) == 0o700
    assert leaf_pin(ensure_tls(tmp_path / "tls", ADDRS, T0 + 5)) == leaf_pin(paths)

def test_changed_addresses_reissue_the_leaf_with_the_same_key(tmp_path):
    pin = leaf_pin(ensure_tls(tmp_path / "tls", ADDRS, T0))
    paths = ensure_tls(tmp_path / "tls", ("192.168.1.21", "10.6.0.1"), T0 + 5)
    assert leaf_pin(paths) == pin and sans(paths) == ["10.6.0.1", "192.168.1.21"]

def test_server_context_is_tls13_only(tmp_path):
    ctx = server_context(ensure_tls(tmp_path / "tls", ADDRS, T0))
    assert ctx.minimum_version == ssl.TLSVersion.TLSv1_3 and ctx.maximum_version == ssl.TLSVersion.TLSv1_3


KEY_USAGES = ("digital_signature", "content_commitment", "key_encipherment", "data_encipherment", "key_agreement",
              "key_cert_sign", "crl_sign", "encipher_only", "decipher_only")


def certificates(paths):
    """The CA's certificate and the leaf's, as `ensure_tls` left them."""
    return tuple(x509.load_pem_x509_certificate(path.read_bytes()) for path in (paths.ca, paths.leaf))


def usage(*granted):
    return x509.KeyUsage(**{name: name in granted for name in KEY_USAGES})


def point_of_key(public_key):
    return public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def common_name(text):
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, text)])


def test_the_ca_and_the_leaf_carry_cc2s_names_extensions_and_dates(tmp_path):
    """CC-2 as amended on 2026-11-07: each certificate's names, its extensions with their criticality and no others,
    and its dates, valid from a day before `now` for 3,650 days."""
    ca, leaf = certificates(ensure_tls(tmp_path / "tls", ADDRS, T0))
    ca_ski = x509.SubjectKeyIdentifier.from_public_key(ca.public_key())
    assert isinstance(ca.public_key().curve, ec.SECP256R1)
    assert ca.subject == ca.issuer == common_name(f"agent-inbox CA {socket.gethostname()}")
    assert leaf.subject == common_name("hera") and leaf.issuer == ca.subject
    assert {type(e.value): (e.value, e.critical) for e in ca.extensions} == {
        x509.BasicConstraints: (x509.BasicConstraints(ca=True, path_length=0), True),
        x509.KeyUsage: (usage("key_cert_sign", "crl_sign"), True),
        x509.SubjectKeyIdentifier: (ca_ski, False)}
    assert {type(e.value): (e.value, e.critical) for e in leaf.extensions} == {
        x509.BasicConstraints: (x509.BasicConstraints(ca=False, path_length=None), True),
        x509.KeyUsage: (usage("digital_signature"), True),
        x509.ExtendedKeyUsage: (x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False),
        x509.SubjectAlternativeName: (x509.SubjectAlternativeName(
            [x509.IPAddress(ipaddress.IPv4Address(address)) for address in ADDRS]), False),
        x509.AuthorityKeyIdentifier: (x509.AuthorityKeyIdentifier.from_issuer_subject_key_identifier(ca_ski), False),
        x509.SubjectKeyIdentifier: (x509.SubjectKeyIdentifier.from_public_key(leaf.public_key()), False)}
    start = datetime.fromtimestamp(T0, UTC) - timedelta(days=1)
    for cert in (ca, leaf):
        assert (cert.not_valid_before_utc, cert.not_valid_after_utc) == (start, start + timedelta(days=3650))


def serve_one(listener, context):
    """Accept one connection and take the server's side of its handshake. A refusal fails the test on the client's
    side, which names the reason, so the server's own error is not raised again here."""
    try:
        conn, _ = listener.accept()
        conn.settimeout(10)
        with context.wrap_socket(conn, server_side=True):
            pass
    except OSError:  # ssl.SSLError is one
        pass


def test_the_strict_default_context_accepts_the_leaf_by_its_address_over_tls_1_3(tmp_path):
    """CC-2: Home Assistant's rest_command, with verify_ssl true, verifies hera through Python's default context,
    strict since 3.13 (it refuses a CA without KeyUsage and a leaf without an AuthorityKeyIdentifier). Trusting
    ca.pem alone, it must accept the leaf for the address it dialled, and what it is served is what the app pins."""
    paths = ensure_tls(tmp_path / "tls", ("127.0.0.1", "10.6.0.1"), time.time())
    client = ssl.create_default_context(cafile=paths.ca)
    assert client.verify_flags & ssl.VERIFY_X509_STRICT and client.check_hostname  # the test is as strict as this
    with socket.create_server(("127.0.0.1", 0)) as listener:
        listener.settimeout(10)
        server = threading.Thread(target=serve_one, args=(listener, server_context(paths)))
        server.start()
        try:
            with client.wrap_socket(socket.create_connection(listener.getsockname(), timeout=10),
                                    server_hostname="127.0.0.1") as tls:
                version, served = tls.version(), x509.load_der_x509_certificate(tls.getpeercert(binary_form=True))
        finally:
            server.join()
    assert version == "TLSv1.3" and spki_pin(point_of_key(served.public_key())) == leaf_pin(paths)


def test_tls_is_0700_its_four_files_0600_and_a_second_start_rewrites_none(tmp_path):
    tls = tmp_path / "tls"
    tls.mkdir()
    tls.chmod(0o755)
    ensure_tls(tls, ADDRS, T0)
    files = {p.name: (stat.S_IMODE(p.stat().st_mode), p.read_bytes()) for p in tls.iterdir()}
    assert {name: mode for name, (mode, _) in files.items()} == dict.fromkeys(
        ("ca.pem", "ca.key", "leaf.pem", "leaf.key"), 0o600)
    assert stat.S_IMODE(tls.stat().st_mode) == 0o700
    ensure_tls(tls, ADDRS[::-1], T0 + 5)  # the same two addresses, whichever is the LAN's
    assert {p.name: (stat.S_IMODE(p.stat().st_mode), p.read_bytes()) for p in tls.iterdir()} == files


def test_certificates_follow_their_keys(tmp_path):
    """A key is made once; a certificate that no longer matches its key or its CA is issued again. A new CA key
    brings a new CA, which signs the leaf again with the pin kept; only a new leaf key changes the pin, and a new
    leaf means pairing again (CC-2)."""
    tls = tmp_path / "tls"
    pin = leaf_pin(ensure_tls(tls, ADDRS, T0))
    (tls / "ca.key").unlink()
    paths = ensure_tls(tls, ADDRS, T0 + 5)
    ca, leaf = certificates(paths)
    # the CA is the new key's: an old ca.pem kept beside a new ca.key would refuse the next leaf that key signs
    assert ca.public_key() == serialization.load_pem_private_key((tls / "ca.key").read_bytes(), None).public_key()
    leaf.verify_directly_issued_by(ca)
    assert leaf_pin(paths) == pin
    paths.key.unlink()
    paths = ensure_tls(tls, ADDRS, T0 + 10)
    assert leaf_pin(paths) != pin
    server_context(paths)  # loading the chain refuses a leaf that is not its key's
    assert sorted(p.name for p in tls.iterdir()) == ["ca.key", "ca.pem", "leaf.key", "leaf.pem"]
