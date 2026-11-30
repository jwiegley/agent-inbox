"""What keeps a turn from ever being sent to a model (the review of 8c4abc88, finding 3): a mask of the gateway's
sanitizer, and every shape and marker that the director's reader of turns withholds on, which the gateway carries
over as `secretsigns`. Every credential here is made up for the test."""
import pytest

from agent_inbox.sanitize import sanitize
from agent_inbox.secretsigns import signs, withheld

# One turn for each shape that the sanitizer does not mask, or masks only in part.
SHAPES = [
    ("user:password@host with no scheme", "I connected as deploy:hunter2@db1.internal and the schema is there."),
    ("URL userinfo", "The mirror is at https://deploy:hunter2@mirror.example.org/simple and it answers."),
    ("a .pgpass row", "I added the row db1.internal:5432:ledger:deploy:hunter2 so that psql stops asking."),
    ("Oracle's user/password@database", "Then sqlplus-style scott/tiger@ORCL worked from the bastion."),
    ("a crypt hash, SHA-512", "The shadow line holds $6$Zq1.w8fK$3bXo7mWcUeYh for that account."),
    ("a crypt hash, bcrypt", "The users table has $2b$12$N9qo8uLOickgx2ZMRZoMye in it."),
    ("a crypt hash, apr1", "The htpasswd entry is $apr1$r31.....$HqJZimcKQFAMYayBlzkrA/ now."),
    ("a bare Basic credential", "The proxy wants Basic ZGVwbG95Omh1bnRlcjI= on every call."),
    ("tskey-", "Tailscale took tskey-auth-kQ3vXy2CNTRL-9mZ for the new node."),
    ("hvs.", "Vault handed back hvs.CAESIJ3xQ9 and the mount is readable."),
    ("ya29.", "The Google call went through with ya29.a0AfH6SMBx for an hour."),
    ("pypi-", "I uploaded with pypi-AgEIcHlwaS5vcmc and the release is live."),
    ("dckr_pat_", "Docker Hub accepted dckr_pat_Xk29fPq and the image is pushed."),
    ("xapp-", "The Slack socket opened with xapp-1-A02B3C4D5-678."),
    ("sk_test_", "Stripe's sandbox took sk_test_4eC39HqLyjWDar and charged nothing."),
    ("a short sk- key", "The key sk-ab12 is the old one; I rotated it."),
    ("AWS's key id", "The role's key is AKIAIOSFODNN7 and it can list the bucket."),
    ("a JSON web token", "The header was eyJhbGciOiJIUzI1NiJ9 and the claims were fine."),
    ("redis-cli -a", "I ran redis-cli -a hunter2 ping and it answered PONG."),
    ("openssl -k", "The archive opens with openssl enc -d -aes-256-cbc -k hunter2 -in dump.enc and nothing else."),
    ("zip -P", "I packed it with zip -P hunter2 out.zip notes.txt for the handoff."),
    ("7z -p", "Unpack it with 7z x -phunter2 bundle.7z when you are ready."),
    ("sqlcmd -P", "The check is sqlcmd -S db1 -U sa -P hunter2 -Q 'select 1' and it returns 1."),
    ("psql -W", "It prompts under psql -W -h db1 ledger as before."),
    ("mongosh -p", "I used mongosh --host db1 -u deploy -p hunter2 to look."),
    ("ldapsearch -w", "The bind is ldapsearch -D cn=admin -w hunter2 -b dc=example and it lists 40 entries."),
    ("smbclient -U", "The share mounts with smbclient //nas/backup -U deploy%hunter2 from hera."),
    ("ssh-keygen -N", "I made the key with ssh-keygen -t ed25519 -N hunter2 -f id_deploy for the runner."),
    ("sudo -S", "The script pipes it: echo hunter2 | sudo -S systemctl restart ledger."),
    ("security -w", "The keychain item was set by security add-generic-password -a deploy -s ledger -w hunter2."),
    ("useradd -p", "The account came from useradd -m -p hunter2hash deploy on the new host."),
    ("curl -u", "I fetched it with curl -u deploy:hunter2 https://mirror.example.org/index and it is current."),
    ("mysql -p", "The dump ran as mysqldump -u root -phunter2 ledger and took a minute."),
    ("armor", "The file begins -----BEGIN OPENSSH PRIVATE KEY----- and I left it alone."),
]


@pytest.mark.parametrize("turn", [turn for _, turn in SHAPES], ids=[name for name, _ in SHAPES])
def test_a_turn_that_holds_a_shape_the_directors_detector_knows_is_withheld(turn):
    assert signs(turn) and withheld(turn)
    assert withheld(sanitize(turn))  # and still after the sanitizer, whatever it masked of it


@pytest.mark.parametrize("turn", [
    "The token is ghp_" + "a1B2" * 9 + " and I have not used it.",           # masked, its ends and its length kept
    "Authorization: Bearer " + "Zx9" * 14,
    "export OPENAI_API_KEY=" + "q7R" * 12,
])
def test_a_turn_that_the_sanitizer_masked_is_withheld_by_its_mask(turn):
    cleaned = sanitize(turn)
    assert "\u27e8masked " in cleaned and withheld(cleaned)
    assert withheld("It read \u27e8masked 12\u27e9 and went on.")            # by the mask alone


@pytest.mark.parametrize("turn", [
    "All lanes pass. Shall I merge the branch now?",
    "The migration is written. I will wait for your word before I run it.",
    "I fixed the off-by-one in `window.py:88`; the suite passes (8641 passed, 59 deselected in 966.30s).",
    "See https://example.org/docs/page?id=7#top for the format, and mail ops@example.org when it lands.",
    "| step | result |\n|---|---|\n| build | ok |\n| deploy | waits on you |",
    "Commit 8c4abc88 is on work/current-gateway; the tree is clean and nothing is pushed.",
    "Run `ssh deploy@db1` and then `ls -la /var/lib/ledger` to see it.",
    "",
])
def test_an_ordinary_turn_is_not_withheld(turn):
    assert signs(turn) == [] and not withheld(turn)


def test_a_sign_broken_by_a_wrap_or_hidden_by_a_format_character_is_still_found():
    wrapped = "x" * 30 + " https://deploy:hunter2@mirr\nor.example.org/simple and more words here."
    assert withheld(wrapped)
    assert withheld("The key is t\u200bskey-auth-kQ3vXy2CNTRL for the node.") is False  # a split prefix is no prefix
    assert withheld("It is at https://deploy:hunter2\uff20mirror.example.org now.")     # a full-width @ reads as @


def test_a_detector_that_fails_withholds(monkeypatch):
    from agent_inbox import secretsigns

    def broken(text, width=None):
        raise RuntimeError("boom")
    monkeypatch.setattr(secretsigns, "signs", broken)
    assert secretsigns.withheld("All lanes pass.") is True
