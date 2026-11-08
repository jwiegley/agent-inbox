# gateway/tests/test_sanitize.py
import itertools
import random
import string
import pytest
from agent_inbox.sanitize import sanitize, mask_credentials, strip_ansi, outbound, looks_like_command
from agent_inbox.vocab import GatewayError, error_body

FORBIDDEN = [0x00, 0x08, 0x0B, 0x0C, 0x0D, 0x1F, 0x7F, 0x85, 0x9F, 0x061C, 0x200B, 0x200D, 0x200F,
             0x202A, 0x202E, 0x2060, 0x2066, 0x2069, 0xFEFF]

@pytest.mark.parametrize("cp", FORBIDDEN)
def test_forbidden_code_points_are_removed(cp):
    assert sanitize("a" + chr(cp) + "b") == ("a\nb" if cp == 0x0D else "ab")

def test_tab_lf_crlf_and_surrogates():
    assert sanitize("a\tb\r\nc\rd\n") == "a\tb\nc\nd\n"
    assert sanitize("a\ud800b") == "a�b"
    assert sanitize("café — 𝔸") == "café — 𝔸"

@pytest.mark.parametrize("secret,masked", [
    ("ghp_" + "A1b2C3d4" * 5, "ghp_⟨masked 44⟩C3d4"),
    ("sk-ant-api03-" + "x" * 40, "sk-a⟨masked 53⟩xxxx"),
    ("AKIAIOSFODNN7EXAMPLE", "AKIA⟨masked 20⟩MPLE"),
])
def test_tokens_keep_start_end_and_length(secret, masked):
    assert mask_credentials(f"use {secret} now") == f"use {masked} now"

def test_key_value_and_bearer_and_url_credentials():
    assert mask_credentials("password=hunter2hunter2") == "password=⟨masked 14⟩"
    assert mask_credentials("Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345") == \
        "Authorization: Bearer abcd⟨masked 32⟩2345"
    assert mask_credentials("https://john:s3cretpass@example.com/x") == "https://john:⟨masked 10⟩@example.com/x"
    block = "-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----"
    assert "AAAA" not in mask_credentials(block)

def test_sanitize_is_idempotent():
    text = "ghp_" + "A1b2C3d4" * 5 + " password=abcdefghijklmnopqrst \x1b x‮y Bearer " + "z" * 30
    once = sanitize(text)
    assert sanitize(once) == once

def test_strip_ansi():
    assert strip_ansi("\x1b[1;31mred\x1b[0m \x1b]0;title\x07ok") == "red ok"

def test_outbound_limits_and_commands():
    assert outbound("Append speed most.​") == "Append speed most."
    with pytest.raises(GatewayError) as e:
        outbound(" \n\t")
    assert e.value.code == "empty_text"
    with pytest.raises(GatewayError) as e:
        outbound("é" * 4001)
    assert e.value.code == "text_too_long"
    assert looks_like_command("  /compact") and looks_like_command("!ls") and not looks_like_command("a/b")


# The tests above are the plan's (Task 4, Step 1). What follows adds each rule of Step 3 on its own, the order the
# rules apply in, and the properties the plan states for the whole: C0.4's set exactly, and a second pass that changes
# nothing on text whose credentials are set apart as they are in real text.

TZ = "America/Los_Angeles"

# Written as escapes, so that no invisible character hides in the tests below.
ZWSP = "\U0000200b"
WORD_JOINER = "\U00002060"
RLO = "\U0000202e"
BOM = "\U0000feff"
REPLACEMENT = "\U0000fffd"
IDEOGRAPHIC_SPACE = "\U00003000"
LINE_SEPARATOR, PARAGRAPH_SEPARATOR = "\U00002028", "\U00002029"
ASTRAL = "\U0001d538"  # 8,000 UTF-16 units and 16,000 UTF-8 bytes in 4,000 of it, but 4,000 code points

# C0.4's ranges as the contracts print them, as (first, last) pairs; TAB and LF are the only controls left out.
C04_RANGES = [(0x00, 0x08), (0x0B, 0x1F), (0x7F, 0x9F), (0x061C, 0x061C), (0x200B, 0x200F), (0x202A, 0x202E),
              (0x2060, 0x2060), (0x2066, 0x2069), (0xFEFF, 0xFEFF)]

# One credential of each token family and its mask, counted by hand: four characters, "⟨masked n⟩", four characters.
TOKENS = [
    ("sk-abcdefghij0123456789", "sk-a⟨masked 23⟩6789"),
    ("sk-proj-" + "q9" * 20, "sk-p⟨masked 48⟩q9q9"),
    ("gho_0123456789abcdefghijklmnopqrstuvwxyz", "gho_⟨masked 40⟩wxyz"),
    ("ghs_0123456789abcdefghijklmnopqrstuvwxyz", "ghs_⟨masked 40⟩wxyz"),
    ("ghu_0123456789abcdefghijklmnopqrstuvwxyz", "ghu_⟨masked 40⟩wxyz"),
    ("ghr_0123456789abcdefghijklmnopqrstuvwxyz", "ghr_⟨masked 40⟩wxyz"),
    ("github_pat_abcdefghijklmnopqrstuv", "gith⟨masked 33⟩stuv"),
    ("xoxa-123456789012-abcdefghij", "xoxa⟨masked 28⟩ghij"),
    ("xoxb-123456789012-abcdefghij", "xoxb⟨masked 28⟩ghij"),
    ("xoxp-123456789012-abcdefghij", "xoxp⟨masked 28⟩ghij"),
    ("xoxr-123456789012-abcdefghij", "xoxr⟨masked 28⟩ghij"),
    ("xoxs-123456789012-abcdefghij", "xoxs⟨masked 28⟩ghij"),
    ("xoxb-1234567890", "⟨masked 15⟩"),  # the least a Slack token has after its prefix is 10
    ("ASIAIOSFODNN7EXAMPLE", "ASIA⟨masked 20⟩MPLE"),
    ("AIza0123456789abcdefghij0123456789ABCDE", "AIza⟨masked 39⟩BCDE"),
    ("eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJlMTIzNDU2", "eyJh⟨masked 60⟩NDU2"),
    ("eyJabcdefghij.eyJabcdefghij.abcdefghij", "eyJa⟨masked 38⟩ghij"),  # the least of each of a JWT's three parts
    ("MA1b2C3d4E5f6G7h8I9j0K1l.Xy12Zq.abcdefghijklmnopqrstuvwxyz0", "MA1b⟨masked 59⟩xyz0"),
    ("NA1b2C3d4E5f6G7h8I9j0K1l2X.Xy12Zq.abcdefghijklmnopqrstuvwxyz0", "NA1b⟨masked 61⟩xyz0"),  # 25 after the N
]

PEM_LABELS = ["PRIVATE KEY", "RSA PRIVATE KEY", "EC PRIVATE KEY", "OPENSSH PRIVATE KEY", "ENCRYPTED PRIVATE KEY",
              "PGP PRIVATE KEY BLOCK"]

ORDINARY = [
    "Write the migration for file (2) only, or both?",
    "Both files — one migration",
    "Neither: leave café as is",
    "Should I run `git push --force-with-lease origin main`?",
    "See https://github.com/org/repo/pull/12#issuecomment-345 or ssh://git@github.com/org/repo.git",
    "Edit gateway/agent_inbox/sanitize.py:42, then run .venv/bin/python -m pytest tests/test_sanitize.py -v",
    "digest 3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a, "
    "commit f9db77c4d2244dba4b75ee694852310b3eff449b",
    "Do you want to proceed?\n ❯ 1. Yes\n   2. No, and tell Claude what to do differently (esc)\n",
    "A token is needed here, and a password: ask John.",
]


def test_the_forbidden_set_is_c0_4s_ranges_exactly():
    forbidden = {cp for first, last in C04_RANGES for cp in range(first, last + 1)}
    # every code point but the surrogates (the next test) and CR (it becomes LF, as the first tests show), in one string
    everything = [cp for cp in range(0x110000) if not 0xD800 <= cp <= 0xDFFF and cp != 0x0D]
    kept = [cp for cp in everything if cp not in forbidden]
    assert sanitize("".join(map(chr, everything))) == "".join(map(chr, kept))
    assert {0x09, 0x0A, 0x20, 0xA0, 0x2028, 0x2029, 0xFFFD} <= set(kept)


def test_every_surrogate_code_point_becomes_one_replacement_character():
    surrogates = "".join(chr(cp) for cp in range(0xD800, 0xE000))
    assert sanitize(surrogates) == REPLACEMENT * 0x800
    # a string holds code points: the two halves of a pair that was never joined are each lone, and UTF-8 has no
    # bytes for either
    assert sanitize(chr(0xD83D) + chr(0xDE00)) == REPLACEMENT * 2
    assert sanitize("\U0001f600") == "\U0001f600"


def test_carriage_returns_become_line_feeds_and_the_unicode_separators_stay():
    assert sanitize("\r\r\n\n\r") == "\n\n\n\n"
    # C0.4 lists neither the line separator nor the paragraph separator, so they stay; NEL is a C1 control and goes
    assert sanitize(f"a{LINE_SEPARATOR}b{PARAGRAPH_SEPARATOR}c\x85d") == f"a{LINE_SEPARATOR}b{PARAGRAPH_SEPARATOR}cd"


def test_ordinary_text_passes_through_byte_for_byte():
    for text in ORDINARY:
        assert sanitize(text) == text


@pytest.mark.parametrize("secret,masked", TOKENS)
def test_each_token_family_is_masked(secret, masked):
    assert mask_credentials(secret) == masked
    assert mask_credentials(f'key="{secret}"\nnext: {secret}.') == f'key="{masked}"\nnext: {masked}.'


@pytest.mark.parametrize("near_miss", [
    "sk-abcdefghij012345678",  # 19 characters after sk-, not 20
    "gho_0123456789abcdefghijklmnopqrstuvwxy",  # 35 after the prefix, not 36
    "github_pat_abcdefghijklmnopqrstu",  # 21, not 22
    "xoxb-123456789",  # 9, not 10
    "AKIAIOSFODNN7EXAMPL",  # 15, not 16
    "AIza0123456789abcdefghij0123456789ABCD",  # 34, not 35
    "eyJabcdefghi.eyJabcdefghij.abcdefghij",  # a header of 9 after its eyJ, not 10
    "eyJabcdefghij.eyJabcdefghi.abcdefghij",  # a payload of 9
    "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0d",  # a signature of 9
    "MA1b2C3d4E5f6G7h8I9j0K1.Xy12Zq.abcdefghijklmnopqrstuvwxyz0",  # 22 characters before the dot, not 23
    "MA1b2C3d4E5f6G7h8I9j0K1l2X3.Xy12Zq.abcdefghijklmnopqrstuvwxyz0",  # 26 before the dot, not at most 25
    "MA1b2C3d4E5f6G7h8I9j0K1l.Xy12Z.abcdefghijklmnopqrstuvwxyz0",  # 5 in the middle, not 6
    "MA1b2C3d4E5f6G7h8I9j0K1l.Xy12Zq.abcdefghijklmnopqrstuvwxyz",  # 26 at the end, not 27
    "ghx_0123456789abcdefghijklmnopqrstuvwxyz",  # x is not one of p, o, u, s, r
])
def test_a_near_miss_is_left_alone(near_miss):
    assert mask_credentials(near_miss) == near_miss


def test_a_value_keeps_its_ends_from_sixteen_code_points_and_its_length_always():
    assert mask_credentials("password=abcdefghijklmno") == "password=⟨masked 15⟩"
    assert mask_credentials("password=abcdefghijklmnop") == "password=abcd⟨masked 16⟩mnop"
    assert mask_credentials("password=" + "é" * 16) == "password=éééé⟨masked 16⟩éééé"  # code points, not bytes
    assert mask_credentials("password=" + ASTRAL * 16) == "password=" + ASTRAL * 4 + "⟨masked 16⟩" + ASTRAL * 4


@pytest.mark.parametrize("text,masked", [
    ("Password: hunter2hunter2", "Password: ⟨masked 14⟩"),
    ('API_KEY="abcdefgh12345678"', 'API_KEY="abcd⟨masked 16⟩5678"'),
    ("x-api-key: abcdefgh12345678", "x-api-key: abcd⟨masked 16⟩5678"),
    ("client_secret=abcdefghij", "client_secret=⟨masked 10⟩"),
    ("access-key = abcdefghijklmno", "access-key = ⟨masked 15⟩"),
    ("passwd:abcdefgh", "passwd:⟨masked 8⟩"),
    ("secret=12345678", "secret=⟨masked 8⟩"),
    ("pwd=12345678", "pwd=⟨masked 8⟩"),
    ("token=12345678", "token=⟨masked 8⟩"),
])
def test_a_key_word_masks_the_value_after_it(text, masked):
    assert mask_credentials(text) == masked


@pytest.mark.parametrize("text", [
    "token=1234567",  # a value of 7 is under the minimum of 8
    "passwords=abcdefghijklmnop",  # the key word is followed at once by something else
    "password abcdefghijklmnop",  # and needs its : or =
    "Enter a token to continue",
    "mypassword=abcdefghijkl",  # a key word is a word of its own
    "secret: it",
])
def test_a_key_word_without_a_value_of_eight_is_left_alone(text):
    assert mask_credentials(text) == text


def test_bearer_masks_the_value_after_it():
    assert mask_credentials("Bearer abcdefgh") == "Bearer ⟨masked 8⟩"
    assert mask_credentials("Bearer abcdefg") == "Bearer abcdefg"
    assert mask_credentials('curl -H "Authorization: Bearer abcdefghijklmnopqrstuvwxyz" https://x.test') == \
        'curl -H "Authorization: Bearer abcd⟨masked 26⟩wxyz" https://x.test'


@pytest.mark.parametrize("url,masked", [
    ("https://user:ab@example.com", "https://user:⟨masked 2⟩@example.com"),
    ("https://user:p@example.com", "https://user:⟨masked 1⟩@example.com"),  # one character is a password too
    ("redis://:hunter2@cache.local:6379/0", "redis://:⟨masked 7⟩@cache.local:6379/0"),
    ("ftp://u:abcdefghijklmnopqrstuvwxyz@host/dir", "ftp://u:abcd⟨masked 26⟩wxyz@host/dir"),
    ("postgres://app:pw1234@db.internal:5432/app?sslmode=require",
     "postgres://app:⟨masked 6⟩@db.internal:5432/app?sslmode=require"),
    ("postgres://u:pa:ss@h/db", "postgres://u:⟨masked 5⟩@h/db"),  # the password may hold a colon
    # the password may hold an @ too: it runs to the last @ before the path
    ("postgres://app:P@ssw0rd@db.internal:5432/app", "postgres://app:⟨masked 8⟩@db.internal:5432/app"),
    ("redis://:s3cr@tvalue99@cache:6379/0", "redis://:⟨masked 13⟩@cache:6379/0"),
    ("https://u:pw@@host/x", "https://u:⟨masked 3⟩@host/x"),  # one that ends in an @
    ("ftp://u:abcd@efghijklmnopqrstuvwxyz@host/dir", "ftp://u:abcd⟨masked 27⟩wxyz@host/dir"),
    # a # or a ? as well, which people leave raw in a connection string: masked whole, and a password of 16 or more
    # keeps its first and last four like any value
    ("DATABASE_URL=postgres://admin:Sup3r#Secret@db.example.com:5432/app",
     "DATABASE_URL=postgres://admin:⟨masked 12⟩@db.example.com:5432/app"),
    ("redis://:my#pass@cache:6379/0", "redis://:⟨masked 7⟩@cache:6379/0"),
    ("REDIS_URL=redis://default:Xk9#mP2$vL@redis.example.com:6379",
     "REDIS_URL=redis://default:⟨masked 10⟩@redis.example.com:6379"),
    ("postgres://app:what?now@db/x", "postgres://app:⟨masked 8⟩@db/x"),
    ("postgres://app:abcdefgh#ijklmnopqr@db/x", "postgres://app:abcd⟨masked 19⟩opqr@db/x"),
    # and an @ together with a # or a ?, when the # or ? comes first: one value, one mask
    ("postgres://admin:Xk9#mP2@vL7q@db/app", "postgres://admin:⟨masked 12⟩@db/app"),  # a #, then an @
    ("postgres://admin:ab?cd@ef@db/app", "postgres://admin:⟨masked 8⟩@db/app"),  # a ?, then an @
    # what follows the first @ could be a host name (letters, digits, dot, hyphen, underscore): one value, one mask
    ("postgres://app:P@ss_word@db/x", "postgres://app:⟨masked 9⟩@db/x"),
    ("postgres://app:P@ss.word@db/x", "postgres://app:⟨masked 9⟩@db/x"),
    ("postgres://app:P@ss-word@db/x", "postgres://app:⟨masked 9⟩@db/x"),
    ("postgres://app:Zq7@Vw9@db/x", "postgres://app:⟨masked 7⟩@db/x"),
])
def test_a_password_in_a_url_is_masked(url, masked):
    once = mask_credentials(url)
    assert once == masked
    assert mask_credentials(once) == once


@pytest.mark.parametrize("url,masked", [
    # A password may hold an @, so the userinfo runs to the last @ before a path. Where something follows the host at
    # once, with no path (a query or a fragment, or an address glued on with a comma), and holds an @ of its own, that
    # run takes in the host and the start of what follows, and a mask of all of it would show the first four
    # characters of what it covers: a short password's own. So when more than a host name comes after the run's first
    # @ and something comes before it, the run is split there. The password up to that @ is masked as the value it is
    # (its first and last four show only from 16 characters), and what follows it, the host or the rest of a password
    # that holds an @, is masked whole with no ends. A run that begins with that @ is the next test's.
    ("mailtos://john:hunter2pw@smtp.gmail.com?to=alerts@example.com",
     "mailtos://john:⟨masked 9⟩@⟨masked 24⟩@example.com"),
    ("mailtos://userid:Tr0ub4dor@server.com?smtp=smtp.server.com&from=noreply@server.com&to=me@server.com",
     "mailtos://userid:⟨masked 9⟩@⟨masked 61⟩@server.com"),
    ("https://admin:hunter2@api.example.com?email=me@x.test", "https://admin:⟨masked 7⟩@⟨masked 24⟩@x.test"),
    ("smtp://app:abc@smtp.example.com:587?from=noreply@example.com", "smtp://app:⟨masked 3⟩@⟨masked 33⟩@example.com"),
    ("https://admin:pass@jenkins.local:8080#user@x.test", "https://admin:⟨masked 4⟩@⟨masked 23⟩@x.test"),
    ("postgres://app:s3cret@db:5432?sslmode=require&contact=me@x.test",
     "postgres://app:⟨masked 6⟩@⟨masked 34⟩@x.test"),
    ("https://u:pw@host?next=me@x.test", "https://u:⟨masked 2⟩@⟨masked 12⟩@x.test"),
    ("https://u:pw@host#me@x.test", "https://u:⟨masked 2⟩@⟨masked 7⟩@x.test"),
    ("mailtos://u:pw@gmail.com?to=a@b.com,c@d.com", "mailtos://u:⟨masked 2⟩@⟨masked 22⟩@d.com"),  # two addresses
    # a password of 16 or more keeps its ends, and what follows its @ still has none
    ("postgres://app:abcdefghijklmnopqrst@db.internal:5432?contact=me@x.test",
     "postgres://app:abcd⟨masked 20⟩qrst@⟨masked 27⟩@x.test"),
    # a password that holds an @ and a # or ? after it is the same shape: nothing of it shows, whichever way it reads
    ("postgres://app:P@ss#w0rd@db/x", "postgres://app:⟨masked 1⟩@⟨masked 7⟩@db/x"),  # an @, then a #
    ("postgres://admin:ab@cd?ef@db/app", "postgres://admin:⟨masked 2⟩@⟨masked 5⟩@db/app"),  # an @, then a ?
    ("https://u:Zq7@Vw9@host.example.com?to=me@x.test", "https://u:⟨masked 3⟩@⟨masked 26⟩@x.test"),  # two @
    # more than a host name after the first @ is not only a query or a fragment
    ("https://u:pw@host.example.com,me@x.test", "https://u:⟨masked 2⟩@⟨masked 19⟩@x.test"),
    ("url=https://u:hunter2@host.example.com;notify=me@x.test", "url=https://u:⟨masked 7⟩@⟨masked 26⟩@x.test"),
    ("(https://u:pw@host.example.com)me@x.test", "(https://u:⟨masked 2⟩@⟨masked 19⟩@x.test"),
    ("postgres://app:P@ssw0rd!@db/x", "postgres://app:⟨masked 1⟩@⟨masked 7⟩@db/x"),  # a common style of password
    ("postgres://app:P@ss:word@db/x", "postgres://app:⟨masked 1⟩@⟨masked 7⟩@db/x"),  # a colon is not in a host name
    ("https://u:P@ss#w0rd-long-enough-xyz@db/x", "https://u:⟨masked 1⟩@⟨masked 23⟩@db/x"),  # a long one: no ends
])
def test_a_password_followed_by_more_than_a_host_name_is_masked_apart_from_it(url, masked):
    once = mask_credentials(url)
    assert once == masked
    assert mask_credentials(once) == once


@pytest.mark.parametrize("url,masked", [
    # A password may begin with an @, and then the run's first @ is its first character: nothing comes before it to
    # split off, and a mask of the run with its ends would show its first four characters, the password's own (all of
    # one of four or fewer). So all of the run is masked whole, with no ends.
    ("mailtos://john:@dminPass@smtp.gmail.com?to=alerts@example.com", "mailtos://john:⟨masked 34⟩@example.com"),
    ("smtp://app:@pw@smtp.example.com:587?from=noreply@example.com", "smtp://app:⟨masked 37⟩@example.com"),
    ("https://admin:@x7!@jenkins.local:8080#user@x.test", "https://admin:⟨masked 28⟩@x.test"),
    ("https://u:@bc@host.example.com?to=me@x.test", "https://u:⟨masked 26⟩@x.test"),
    ("https://u:@bc@host.example.com,me@x.test", "https://u:⟨masked 23⟩@x.test"),  # an address glued on
    ("mailtos://user:@@@smtp.example.com?to=me@x.test", "mailtos://user:⟨masked 25⟩@x.test"),  # a password of @@
    # a long one shows no ends, as a long password does whose part before its first @ is short
    ("mailtos://john:@bcdefghijklmnopqrstu@smtp.gmail.com?to=alerts@example.com",
     "mailtos://john:⟨masked 46⟩@example.com"),
])
def test_a_password_that_begins_with_an_at_is_masked_whole_before_more_than_a_host_name(url, masked):
    once = mask_credentials(url)
    assert once == masked
    assert mask_credentials(once) == once


@pytest.mark.parametrize("url,masked", [
    # a port and a query or fragment with an @, and no password at all: the run is read as a password and masked, which
    # the contracts accept (a label the sanitizer changed is refused, C8.2, so this fails closed)
    ("https://example.com:8080?email=a@b.com", "https://example.com:⟨masked 12⟩@b.com"),
    ("https://example.com:8080#me@here", "https://example.com:⟨masked 7⟩@here"),
    # an empty password: the run begins with its first @, so nothing comes before it to split off, and all of the run
    # is masked whole, with no ends whatever its length
    ("https://u:@host?next=me@x.test", "https://u:⟨masked 13⟩@x.test"),
    ("https://u:@host.example.com?next=me@x.test", "https://u:⟨masked 25⟩@x.test"),
    # a path ends the run: nothing after the first / belongs to the userinfo
    ("https://u:pw@host/x?next=me@x.test", "https://u:⟨masked 2⟩@host/x?next=me@x.test"),
    ("https://u:pw@host/#me@x.test", "https://u:⟨masked 2⟩@host/#me@x.test"),
    ("mailtos://john:hunter2pw@smtp.gmail.com/?to=alerts@example.com",
     "mailtos://john:⟨masked 9⟩@smtp.gmail.com/?to=alerts@example.com"),
])
def test_where_a_url_password_run_ends_and_what_it_costs(url, masked):
    once = mask_credentials(url)
    assert once == masked
    assert mask_credentials(once) == once


# passwords none of whose runs of three characters a URL below holds, so that such a run in the output is the
# password's own; the last begins with an @, as a password may
SECRET = "Zq7~Vw9^Lk3%Xj5"
WITH_AT = "Zq7@Vw9^Lk3%Xj5"
WITH_SYMBOLS = "Zq7#Vw9@Lk3?Xj5"
AT_FIRST = "@q7~Vw9^Lk3%Xj5"
BEFORE_QUERY = [
    "https://u:{}@host.example.com?to=me@x.test",
    "https://u:{}@host.example.com#me@x.test",
    "smtp://app:{}@smtp.example.com:587?from=noreply@example.com",
    "mailtos://john:{}@smtp.gmail.com?to=alerts@example.com",
    "postgres://app:{}@db:5432?sslmode=require&contact=me@x.test",
    "https://u:{}@h?x=y@z",
    "https://u:{}@host.example.com,me@x.test",
    "url=https://u:{}@host.example.com;notify=me@x.test",
    "(https://u:{}@host.example.com)me@x.test",
]


# not glue: what ends a run (the / and the quotes), the @ that a second address brings of its own, and the host name's
# own characters; every other punctuation character is
GLUE = [c for c in string.punctuation if c not in "/\"'@.-_"]


@pytest.mark.parametrize("glue", GLUE)
def test_whatever_glues_an_address_to_a_host_the_short_password_stays_hidden(glue):
    once = mask_credentials(f"https://u:Zq7Vw9@host.example.com{glue}me@x.test")
    assert once == "https://u:⟨masked 6⟩@⟨masked 19⟩@x.test"
    assert mask_credentials(once) == once


@pytest.mark.parametrize("template", BEFORE_QUERY)
@pytest.mark.parametrize("secret", [SECRET, WITH_AT, WITH_SYMBOLS, AT_FIRST])
def test_no_part_of_a_short_url_password_shows_before_more_than_a_host_with_an_at(template, secret):
    colon = template[:template.index("{}")]  # the URL up to the user's colon
    for length in range(1, 16):  # every length from 1 to 15, which a mask hides whole
        password = secret[:length]
        once = mask_credentials(template.format(password))
        # a mask comes right after the colon: the runs of three below cannot see a password of one or two characters,
        # and an @ of its own is in every URL
        assert once.startswith(colon + "⟨"), (password, once)
        assert all(password[i:i + 3] not in once for i in range(length - 2)), (password, once)
        assert mask_credentials(once) == once, (password, once)


# every password of one to four characters over a letter and the symbols that shape a run: an @, a # and a ?, a colon,
# and a ! for any other character that no host name holds
SHORT_PASSWORDS = ["".join(chars) for n in range(1, 5) for chars in itertools.product("a@#?:!", repeat=n)]


@pytest.mark.parametrize("template", BEFORE_QUERY)
def test_a_mask_comes_right_after_the_colon_for_every_short_password_of_symbols(template):
    colon = template[:template.index("{}")]
    for password in SHORT_PASSWORDS:
        once = mask_credentials(template.format(password))
        assert once.startswith(colon + "⟨"), (password, once)
        assert mask_credentials(once) == once, (password, once)


def test_a_long_url_password_is_masked_whole():
    password = "Ab1#" * 1250  # 5,000 characters
    assert mask_credentials(f"https://u:{password}@host/x") == "https://u:Ab1#⟨masked 5000⟩Ab1#@host/x"


@pytest.mark.parametrize("text", [
    "https://github.com/org/repo/pull/12",
    "ssh://git@github.com/org/repo.git",
    "git@github.com:org/repo.git",
    "http://localhost:3000/@vite/client",
    "https://example.com:8443/path",
    "https://example.com/docs:v2@latest",  # an @ in the path is not a user
    "https://example.com:8080/x?email=a@b.com",  # nor in a query after a path
    "https://example.com:8080/#me@here",  # nor in a fragment after one
    "https://example.com:8080?x=1",  # a query or a fragment with no @ holds no password
    "https://example.com:8080#top",
    "Open http://localhost:3000 and mail me@x.test",  # white space ends the userinfo, and so does a quote
    "Visit http://localhost, then write to ann:smith@x.test",  # and it ends the user before a colon too
    '["http://localhost:3000","me@x.test"]',
    "['http://localhost:3000','me@x.test']",
    "https://user:@example.com/x",  # an empty password is no credential
    "mailto:john@example.com",
])
def test_a_url_without_a_password_is_left_alone(text):
    assert mask_credentials(text) == text


@pytest.mark.parametrize("password,masked", [
    # a password of 16 or more keeps four characters at each end: an @ in each place among them
    ("P@ssw0rd-is-long-enough", "P@ss⟨masked 23⟩ough"),
    ("@bcdefghijklmnopqrstu", "@bcd⟨masked 21⟩rstu"),
    ("ab@defghijklmnopqrst", "ab@d⟨masked 20⟩qrst"),
    ("abc@efghijklmnopqrst", "abc@⟨masked 20⟩qrst"),
    ("a@b@defghijklmnopqrs", "⟨masked 1⟩@⟨masked 18⟩"),  # a second @ is not in a host name: the run splits
    ("a:b@defghijklmnopqrstu", "a:b@⟨masked 22⟩rstu"),  # a colon as well as an @
    ("abcdefghijklmnopq@rs", "abcd⟨masked 20⟩q@rs"),
    ("abcdefghijklmnopqrs@", "abcd⟨masked 20⟩qrs@"),
    # a # or a ? in each place too
    ("#bcdefghijklmnopqrstu", "#bcd⟨masked 21⟩rstu"),
    ("a#b@defghijklmnopqrstu", "a#b@⟨masked 22⟩rstu"),
    ("abc?efghijklmnopqrst", "abc?⟨masked 20⟩qrst"),
    ("a?b#defghijklmnopqrs", "a?b#⟨masked 20⟩pqrs"),
    ("a?b@defghijklmnopqrs", "a?b@⟨masked 20⟩pqrs"),  # a ? and an @ together: the @ would end a short password
    ("abcdefghijklmnopq#rs", "abcd⟨masked 20⟩q#rs"),
    ("abcdefghijklmnopqrs?", "abcd⟨masked 20⟩qrs?"),
    ("abcdefghijklmnop#?#@", "abcd⟨masked 20⟩#?#@"),
    # an @ followed by a # or a ? splits the run: the password before the @ keeps its ends from 16 characters, what
    # follows has none
    ("abcdefghijklmnop#?@#", "abcd⟨masked 18⟩op#?@⟨masked 1⟩"),
    ("abcdefghijklmnopq@r?s", "abcd⟨masked 17⟩nopq@⟨masked 3⟩"),
    ("abcdefghijklmnop@?", "abcd⟨masked 16⟩mnop@⟨masked 1⟩"),
])
def test_a_second_pass_finds_no_password_in_a_masked_url(password, masked):
    once = mask_credentials(f"postgres://app:{password}@db.internal:5432/app")
    assert once == f"postgres://app:{masked}@db.internal:5432/app"
    assert mask_credentials(once) == once


@pytest.mark.parametrize("label", PEM_LABELS)
def test_a_private_key_block_is_masked_whole(label):
    block = f"-----BEGIN {label}-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\nAAAA\n-----END {label}-----"
    assert mask_credentials(f"key:\n{block}\ndone") == f"key:\n----⟨masked {len(block)}⟩----\ndone"


def test_two_private_key_blocks_are_masked_one_by_one():
    one = "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----"
    two = "-----BEGIN EC PRIVATE KEY-----\nBBBB\n-----END EC PRIVATE KEY-----"
    assert mask_credentials(f"{one}\nkeep me\n{two}") == \
        f"----⟨masked {len(one)}⟩----\nkeep me\n----⟨masked {len(two)}⟩----"


@pytest.mark.parametrize("label", ["PUBLIC KEY", "CERTIFICATE", "CERTIFICATE REQUEST"])
def test_other_pem_blocks_are_not_secrets(label):
    block = f"-----BEGIN {label}-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOC\n-----END {label}-----"
    assert mask_credentials(block) == block


def test_a_credential_inside_another_is_masked_once():
    token = "ghp_" + "A1b2C3d4" * 5
    assert mask_credentials(f"Authorization: Bearer {token}") == "Authorization: Bearer ghp_⟨masked 44⟩C3d4"
    assert mask_credentials(f"password={token}") == "password=ghp_⟨masked 44⟩C3d4"
    assert mask_credentials(f"https://john:{token}@github.com/org/repo") == \
        "https://john:ghp_⟨masked 44⟩C3d4@github.com/org/repo"


def test_the_token_rules_apply_before_the_key_word_rule():
    token = "ghp_" + "A1b2C3d4" * 5
    # the token is masked first, so the key word's value ends where that mask begins: after abc:ghp_, which is 8
    assert mask_credentials(f"password=abc:{token}") == "password=⟨masked 8⟩⟨masked 44⟩C3d4"


def test_the_url_rule_applies_after_the_key_word_rule():
    # the key word's value is the whole URL, masked once; the URL rule then finds no password left in it
    assert mask_credentials("password=https://u:pw@host/x") == "password=http⟨masked 19⟩st/x"


def test_sanitize_cleans_before_it_masks_so_an_invisible_character_hides_nothing():
    split = "ghp_A1b2C3d4A1b2C3d4" + ZWSP + "A1b2C3d4A1b2C3d4" + WORD_JOINER + "A1b2C3d4"
    assert sanitize(split) == "ghp_⟨masked 44⟩C3d4"
    assert sanitize(f"password=hunter2{ZWSP}hunter2") == "password=⟨masked 14⟩"


def test_mask_credentials_only_masks():
    untouched = "a\r\nb" + ZWSP + "\x1b" + chr(0xD800)
    assert mask_credentials(untouched) == untouched


# URL passwords with an @, a # or a ? in them: short, long, and with the symbol in the part a mask keeps at its start or
# its end
SYMBOL_PASSWORDS = [
    "P@ssw0rd-is-long-enough", "s3cr@tvalue99", "pw@", "@@", "abcdefghijklmnopq@rs", "a@b@defghijklmnopqrs",
    "Sup3r#Secret", "what?now", "abcdefgh#ijklmnopqr", "P@ss#w0rd", "Xk9#mP2@vL7q", "#?bcdefghijklmn?#",
]


def random_text(rng):
    """Words, credentials in each form the rules know (alone, after a key word, a Bearer, in a URL, in a key block),
    masks that are already there and invisible noise, with white space between any two of them as in real text."""
    values = [secret for secret, _ in TOKENS] + ["hunter2hunter2", "abcdefghijklmnopqrstuvwxyz", "12345678", "abc"]
    quote = rng.choice(["", '"'])
    forms = [
        lambda: rng.choice(values),
        lambda: rng.choice(["password", "Password", "token", "api_key", "x-api-key", "client-secret", "pwd"])
        + rng.choice(["=", ": ", " = "]) + quote + rng.choice(values),
        lambda: "Authorization: Bearer " + rng.choice(values),
        lambda: f"https://user:{rng.choice(values + SYMBOL_PASSWORDS)}@host/path",
        lambda: f"redis://:{rng.choice(values + SYMBOL_PASSWORDS)}@host:6379/0",
        lambda: f"mailtos://user:{rng.choice(values + SYMBOL_PASSWORDS)}@smtp.example.com?to=me@x.test",
        lambda: f"https://user:{rng.choice(values + SYMBOL_PASSWORDS)}@host.example.com#me@x.test",
        lambda: f"-----BEGIN PRIVATE KEY-----\n{rng.choice(values)}\n-----END PRIVATE KEY-----",
        lambda: rng.choice(["Should I run git push?", "token", "Bearer", "password:", "see https://github.com/org"]),
        lambda: rng.choice(["⟨masked 14⟩", "abcd⟨masked 20⟩wxyz", "password=⟨masked 14⟩"]),
        lambda: rng.choice([ZWSP, RLO, "\x1b[31m", "\x00"]),
    ]
    separator = rng.choice([" ", "  ", "\t", "\n", "\r\n", ", ", " ; "])
    return separator.join(rng.choice(forms)() for _ in range(rng.randint(1, 8)))


def test_a_second_pass_changes_nothing_on_realistic_mixtures():
    rng = random.Random(20261107)
    for _ in range(4000):
        text = random_text(rng)
        once = sanitize(text)
        assert sanitize(once) == once, repr(text)


@pytest.mark.parametrize("raw,plain", [
    ("\x1b[?25l\x1b[2Jtext\x1b[1;1H", "text"),
    ("\x1b[38;5;196mred\x1b[0m", "red"),
    ("\x1b[ qcursor", "cursor"),
    ("\x1b]8;;https://x.test\x1b\\link\x1b]8;;\x1b\\", "link"),
    ("\x1b]0;title\x07shown", "shown"),
    ("a\x1b[3~b\x1b[2@c", "abc"),
    ("a\x1b7b\x1b8c\x1b=d\x1b>e\x1bcf\x1bMg", "abcdefg"),
    ("café — 𝔸 [31m (no escape)", "café — 𝔸 [31m (no escape)"),
])
def test_strip_ansi_removes_escape_sequences_and_nothing_else(raw, plain):
    assert strip_ansi(raw) == plain


def test_an_escape_that_opens_nothing_is_left_for_sanitize_to_drop():
    assert strip_ansi("ok\x1b") == "ok\x1b"
    assert strip_ansi("\x1b\x1b[31mx") == "\x1bx"
    assert strip_ansi("ok\x1b[31") == "ok\x1b[31"  # a CSI that never ends is not half eaten
    assert strip_ansi("a\x1b b") == "a\x1b b"  # nor is an ESC and a space
    assert sanitize("ok\x1b") == "ok"


def test_an_osc_without_its_terminator_swallows_no_text():
    assert strip_ansi("\x1b]0;title\x1b[31mred\x07") == "0;titlered\x07"


def test_stripping_first_lets_a_credential_be_seen():
    pane = "\x1b[31mpassword=hunter2hunter2\x1b[0m"
    assert sanitize(strip_ansi(pane)) == "password=⟨masked 14⟩"


def test_outbound_limit_counts_code_points_after_sanitizing():
    assert outbound("é" * 4000) == "é" * 4000
    assert outbound(ASTRAL * 4000) == ASTRAL * 4000
    assert outbound("a" * 4000 + ZWSP * 10) == "a" * 4000
    for too_long in ("a" * 4001, ASTRAL * 4001):
        with pytest.raises(GatewayError) as e:
            outbound(too_long)
        assert e.value.code == "text_too_long"


def test_outbound_counts_the_text_as_masked():
    text = "a " * 1980 + "password=" + "z" * 100  # 4,069 code points as typed, 3,989 once the value is masked
    assert outbound(text) == "a " * 1980 + "password=zzzz⟨masked 100⟩zzzz"


def test_outbound_takes_another_limit():
    assert outbound("a" * 300, limit=300) == "a" * 300
    with pytest.raises(GatewayError) as e:
        outbound("a" * 301, limit=300)
    assert e.value.code == "text_too_long"


def test_outbound_whitespace_only_is_empty_whatever_its_length():
    for blank in ("", " ", "\xa0" + IDEOGRAPHIC_SPACE + "\n", ZWSP + BOM, "\x00\x1b", " " * 5000):
        with pytest.raises(GatewayError) as e:
            outbound(blank)
        assert e.value.code == "empty_text"


def test_outbound_returns_the_sanitized_text_unstripped():
    assert outbound("  hi\r\n") == "  hi\n"
    assert outbound("password=hunter2hunter2") == "password=⟨masked 14⟩"


@pytest.mark.parametrize("text,code,reason", [
    (" ", "empty_text", "Nothing to send."),
    ("x" * 4001, "text_too_long", "Too long: at most 4000 characters."),
])
def test_outbound_refusals_render_through_the_error_body(text, code, reason):
    with pytest.raises(GatewayError) as e:
        outbound(text)
    assert error_body(e.value, TZ) == (
        422, {"error": {"code": code, "reason": reason, "args": {}, "retry_after_s": None}})


def test_looks_like_command_judges_the_first_non_blank_character():
    for text in ("/", "!", "\n\t /x", "!ls -la", IDEOGRAPHIC_SPACE + "/compact"):
        assert looks_like_command(text), repr(text)
    for text in ("", "   ", "hello /compact", "a!b", "Is it /compact or !ls?"):
        assert not looks_like_command(text), repr(text)
    assert looks_like_command(outbound(ZWSP + "/compact"))  # what the composer would be given starts with a slash
