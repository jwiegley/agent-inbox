import hashlib

import pytest

from agent_inbox.notify.pushcall import Endpoint, check_host, parse_endpoint, usable
from agent_inbox.vocab import GatewayError

FCM = "https://fcm.googleapis.com/fcm/send/abc:DEF_-123"
MALFORMED = [
    None, 7, b"https://fcm.googleapis.com/x", "", "fcm.googleapis.com/x", "//fcm.googleapis.com/x",
    "http://fcm.googleapis.com/x", "HTTPS://fcm.googleapis.com/x", "ftp://fcm.googleapis.com/x",
    "https://fcm.googleapis.com", "https://fcm.googleapis.com?x=1",                      # no path
    "https://user@fcm.googleapis.com/x", "https://user:pw@fcm.googleapis.com/x",         # a user
    "https://fcm.googleapis.com@evil.example/x", "https://evil.example\\@fcm.googleapis.com/x",
    "https://fcm.googleapis.com%2f@evil.example/x", "https://fcm.googleapis.com%40evil.example/x",
    "https://fcm.googleapis.com:443/x", "https://fcm.googleapis.com:8443/x",             # a port
    "https://fcm.googleapis.com:/x",
    "https://fcm.googleapis.com./x", "https://.fcm.googleapis.com/x",                    # dots
    "https://fcm..googleapis.com/x",
    "https://FCM.googleapis.com/x", "https://fcm.googleapis.COM/x",                      # capitals
    "https://f\u0441m.googleapis.com/x", "https://fcm.googleapis.com\u3002evil.example/x",   # outside ASCII
    "https://-fcm.googleapis.com/x", "https://fcm-.googleapis.com/x",
    "https://" + "a" * 64 + ".push.apple.com/x",
    "https://[::1]/x", "https://fcm.googleapis.com/x#frag", "https://fcm.googleapis.com/x y",
    "https://fcm.googleapis.com/x\n", "https://fcm.googleapis.com/x\x00", "https://fcm.googleapis.com/\u00e9",
    " https://fcm.googleapis.com/x", "https://fcm.googleapis.com/x ",
    "https://fcm.googleapis.com/" + "x" * 2022,                                          # 2,049 characters
    "http://127.0.0.1:7446/push/abc"]                                                    # the fake, in production
REFUSED = [
    "https://example.com/x", "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com.evil.example/x",
    "https://web.push.apple.com.evil.example/x", "https://evilpush.apple.com/x", "https://push.apple.com/x",
    "https://notify.windows.com/x", "https://xfcm.googleapis.com/x", "https://sub.fcm.googleapis.com/x",
    "https://updates.push.services.mozilla.com.example.org/x", "https://mozilla.com/x",
    "https://17.0.0.1/x", "https://127.0.0.1/x", "https://localhost/x", "https://xn--fcm-googleapis-com.example/x",
    "https://inbox.vulcan.lan/v1/ha/answer", "https://hera.lan/x"]
ALLOWED = [
    (FCM, "fcm.googleapis.com"),
    ("https://updates.push.services.mozilla.com/wpush/v2/gAAAAA", "updates.push.services.mozilla.com"),
    ("https://web.push.apple.com/QGuXB5bE9x", "web.push.apple.com"),
    ("https://db5p.notify.windows.com/w/?token=AwYAAAD%2f", "db5p.notify.windows.com"),
    ("https://fcm.googleapis.com/" + "x" * 2021, "fcm.googleapis.com")]                  # 2,048 characters


@pytest.mark.parametrize("text", MALFORMED)
def test_an_endpoint_out_of_form_is_malformed_and_never_reaches_the_host_rule(text):       # Review Focus 3
    for check in (parse_endpoint, usable):
        with pytest.raises(GatewayError) as refusal:
            check(text, "prod")
        assert refusal.value.code == "malformed"


@pytest.mark.parametrize("text", REFUSED)
def test_only_the_listed_hosts_pass(text):                                                 # Review Focus 3
    for env in ("prod", "dev"):
        endpoint = parse_endpoint(text, env)                # its form is an address's
        for refuse in (lambda: check_host(endpoint, env), lambda: usable(text, env)):
            with pytest.raises(GatewayError) as refusal:
                refuse()
            assert refusal.value.code == "push_host_refused"


@pytest.mark.parametrize("text, host", ALLOWED)
def test_a_push_services_address_is_taken_as_it_stands(text, host):
    for env in ("prod", "dev"):
        endpoint = usable(text, env)
        assert endpoint == Endpoint(url=text, host=host, audience="https://" + host,
                                    sha256=hashlib.sha256(text.encode()).hexdigest())
        assert text not in repr(endpoint) and text.rpartition("/")[2] not in repr(endpoint) and host in repr(endpoint)


def test_development_also_takes_the_fleets_fake_on_loopback_over_http():
    endpoint = usable("http://127.0.0.1:7446/push/abc", "dev")
    assert (endpoint.host, endpoint.audience) == ("127.0.0.1", "http://127.0.0.1:7446")
    for text in ("http://127.0.0.2:7446/push/abc", "http://localhost:7446/push/abc", "http://127.0.0.1/push/abc",
                 "http://127.0.0.1:70000/push/abc", "http://127.0.0.1:07446/push/abc", "http://127.0.0.1:7446",
                 "http://user@127.0.0.1:7446/push/abc", "http://192.168.1.20:7446/push/abc"):
        with pytest.raises(GatewayError) as refusal:
            usable(text, "dev")
        assert refusal.value.code == "malformed", text
