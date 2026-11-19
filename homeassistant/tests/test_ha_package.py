"""H1's package against the contracts' patterns and rules (C7.2, C7.3, C7.5)."""
import ast
import json
import re
import unittest
from pathlib import Path

import yaml

try:
    import jinja2
except ImportError:  # only RenderTests needs it
    jinja2 = None

HA = Path(__file__).resolve().parents[1]
PACKAGE_FILE = HA / "packages" / "agent_inbox.yaml"


class Secret(str):
    """A !secret reference, kept as the secret's name."""


def load(path):
    class Loader(yaml.SafeLoader):
        pass
    Loader.add_constructor("!secret", lambda loader, node: Secret(loader.construct_scalar(node)))
    with path.open() as f:
        return yaml.load(f, Loader=Loader)


PACKAGE = load(PACKAGE_FILE)
SCRIPT = PACKAGE["script"]["agent_inbox_notify"]
PATTERNS = SCRIPT["variables"]
AUTOMATIONS = {a["id"]: a for a in PACKAGE["automation"]}
ANSWER_RE = AUTOMATIONS["agent_inbox_answer"]["variables"]["answer_action_re"]


def matches(pattern, value):
    """Home Assistant's regex_match filter: re.match."""
    return re.match(pattern, value) is not None


def notify_calls(node):
    """Every call of the iPhone's notify action in node, in the file's order."""
    if isinstance(node, dict):
        found = [node] if node.get("action") == "agent_inbox_notify_action" and isinstance(node["action"], Secret) else []
        return found + [call for value in node.values() for call in notify_calls(value)]
    if isinstance(node, list):
        return [call for item in node for call in notify_calls(item)]
    return []


ACTION_VECTORS = (  # C7.5: (identifier, valid for the script, valid for the answer automation)
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:A:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:reply:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:read:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),   # C7.2's two other kinds that the automation
    ("AINBOX:2805c8d5d9dfcc11:done:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),   # keeps (C7.3), beside C7.5's own table
    ("AINBOX:2805c8d5d9dfcc11:later:IQ1fYFGJ1gIYLRsnaQhxhg", True, False),
    ("AINBOX:2805C8D5D9DFCC11:1:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:yes:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:0:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxh", False, False),
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg:x", False, False))
LINK_VECTORS = (("https://inbox.hera.lan/item/2805c8d5d9dfcc11", True), ("https://inbox.hera.lan/stream", True),
                ("https://inbox.hera.lan/item/2805c8d5d9dfcc1", False),
                ("https://inbox.hera.lan/item/2805c8d5d9dfcc11?x=1", False), ("https://example.com/", False),
                ("http://inbox.hera.lan/item/2805c8d5d9dfcc11", False),            # an http link
                ("https://inbox.hera.lan.example.com/stream", False),              # another host
                ("https://inboxxhera.lan/stream", False),                          # the dots are dots
                ("https://inbox.vulcan.lan/stream", False),                        # the origin until 2026-11-18
                ("agentinbox://stream", False))                                    # the native app's link


class PatternTests(unittest.TestCase):
    def test_action_identifiers(self):
        for value, script_ok, answer_ok in ACTION_VECTORS:
            with self.subTest(value=value):
                self.assertIs(matches(PATTERNS["button_id_re"], value), script_ok)
                self.assertIs(matches(ANSWER_RE, value), answer_ok)

    def test_links(self):
        for value, ok in LINK_VECTORS:
            with self.subTest(value=value):
                self.assertIs(matches(PATTERNS["link_re"], value), ok)

    def test_patterns_refuse_a_final_newline(self):
        # Review Focus 5
        for name, value in (("tag_re", "2805c8d5d9dfcc11"), ("group_re", "health"), ("link_re", "https://inbox.hera.lan/stream"),
                            ("level_re", "active"), ("kind_re", "open"), ("button_id_re", ACTION_VECTORS[0][0])):
            with self.subTest(name=name):
                self.assertTrue(matches(PATTERNS[name], value))
                self.assertFalse(matches(PATTERNS[name], value + "\n"))
        self.assertFalse(matches(ANSWER_RE, ACTION_VECTORS[0][0] + "\n"))

    def test_the_field_rules_of_c7_2(self):
        for name, value, ok in (("tag_re", "2805c8d5d9dfcc11", True), ("tag_re", "2805C8D5D9DFCC11", False),
                                ("group_re", "5d792aa5e3315692", True), ("group_re", "health", True), ("group_re", "Health", False),
                                ("level_re", "passive", True), ("level_re", "time-sensitive", True), ("level_re", "critical", False),
                                ("title_re", "", True), ("title_re", "x" * 100, True), ("title_re", "x" * 101, False),
                                ("title_re", "YES/NO ! · ingest-worker-2 · andoria-08", True),
                                ("title_re", "a\tb", False), ("title_re", "a\nb", False),
                                ("body_re", "", False), ("body_re", "x" * 1500, True), ("body_re", "x" * 1501, False),
                                ("body_re", "Write it?\n★1 File (2) only · 2 Both files\nNo deadline. The session waits.", True),
                                ("body_re", "a\tb", False), ("body_re", "a\rb", False), ("body_re", "a\x7fb", False),
                                ("kind_re", "later", True), ("kind_re", "url", False),
                                ("button_title_re", "", False), ("button_title_re", "1 File (2) only ★", True),
                                ("button_title_re", "x" * 24, True), ("button_title_re", "x" * 25, False),
                                ("placeholder_re", "", True), ("placeholder_re", "x" * 40, True), ("placeholder_re", "x" * 41, False)):
            with self.subTest(name=name, value=value[:24]):
                self.assertIs(matches(PATTERNS[name], value), ok)


class StructureTests(unittest.TestCase):
    def test_the_webhook_is_local_and_post_only(self):
        automation = AUTOMATIONS["agent_inbox_webhook"]
        self.assertEqual(automation["triggers"], [{"trigger": "webhook", "webhook_id": "agent_inbox_webhook_id",
                                                   "allowed_methods": ["POST"], "local_only": True}])
        self.assertIsInstance(automation["triggers"][0]["webhook_id"], Secret)
        self.assertEqual(automation["actions"], [{"action": "script.agent_inbox_notify", "data": {"call": "{{ trigger.json }}"}}])

    def test_the_answer_automation(self):
        automation = AUTOMATIONS["agent_inbox_answer"]
        self.assertEqual(automation["triggers"], [{"trigger": "event", "event_type": "mobile_app_notification_action"}])
        self.assertIn("regex_match(answer_action_re)", automation["conditions"][0]["value_template"])
        # The whole condition and the reading of `notified`, word for word: these run without jinja2 too, and the
        # gateway's fake Home Assistant renders neither (README.md, "Tests").
        self.assertEqual(automation["conditions"], [{"condition": "template", "value_template": (
            "{{ trigger.event.data.action is string and trigger.event.data.action | regex_match(answer_action_re) }}")}])
        self.assertEqual(list(automation["actions"][1]["variables"]), ["status", "notified", "fallback"])
        self.assertEqual(automation["actions"][1]["variables"]["notified"],
                         "{{ status is not none and result.content is mapping and result.content.notified is true }}")
        call = automation["actions"][0]
        self.assertEqual((call["action"], call["response_variable"], call["continue_on_error"]),
                         ("rest_command.agent_inbox_answer", "result", True))
        self.assertEqual(set(call["data"]), {"action", "reply_text", "action_data", "user_id", "source_device_id", "source_device_name"})
        self.assertIn("trigger.event.context.user_id", call["data"]["user_id"])
        text = PACKAGE_FILE.read_text()
        for line in ("Not sent: hera did not answer", "Not sent: hera refused the answer"):
            self.assertEqual(text.count(line), 1)

    def test_notify_failures_are_reported(self):
        # Final review M4: the script's and the answer automation's own lines too, such as a notify action that is gone.
        automation = AUTOMATIONS["agent_inbox_notify_failures"]
        self.assertEqual(automation["triggers"], [{"trigger": "event", "event_type": "system_log_event", "event_data": {"name": name}}
                                                  for name in ("homeassistant.components.mobile_app.notify",
                                                               "homeassistant.components.script.agent_inbox_notify",
                                                               "homeassistant.components.automation.agent_inbox_answers")])
        self.assertEqual(automation["actions"][0]["action"], "rest_command.agent_inbox_report")
        self.assertIn("rate_limited", automation["actions"][0]["data"]["kind"])
        self.assertIn("homeassistant.components.mobile_app.notify", automation["actions"][0]["data"]["kind"])

    def test_answer_fields_travel_as_json(self):
        # Final review I5: each answer field is rendered with to_json, and the payload reads it back with from_json.
        call = AUTOMATIONS["agent_inbox_answer"]["actions"][0]
        payload = PACKAGE["rest_command"]["agent_inbox_answer"]["payload"]
        for name, template in call["data"].items():
            with self.subTest(name=name):
                self.assertRegex(template, r"^\{\{ [^{}]* \| to_json \}\}$")
                # A value Home Assistant typed anyway (a JSON object or number) is taken as it is: from_json needs text.
                self.assertIn(f'"{name}": {name} | from_json if {name} is string else {name}', payload)

    def test_the_reports_tag_travels_as_json(self):
        refusal = SCRIPT["sequence"][0]["then"][0]
        self.assertEqual(refusal["action"], "rest_command.agent_inbox_report")
        self.assertRegex(refusal["data"]["tag"], r"^\{\{ \(.*\) \| to_json \}\}$")
        self.assertIn('"tag": tag | from_json if tag is string else tag', PACKAGE["rest_command"]["agent_inbox_report"]["payload"])

    def test_each_notify_call_is_one_mapping_template(self):
        # Final review I5: Home Assistant types a rendered value, but not a string inside a rendered mapping.
        calls = notify_calls(PACKAGE)
        self.assertEqual(len(calls), 4)  # the clear, the notify with and without a title, the answer's fallback
        for call in calls:
            with self.subTest(data=str(call["data"])[:60]):
                self.assertIsInstance(call["data"], str)
                self.assertRegex(call["data"], r"(?s)^\{\{ \{.*\} \}\}$")
                self.assertEqual((call["data"].count("{{"), call["data"].count("{%")), (1, 0))  # one expression

    def test_the_two_rules_that_differ_from_the_plan(self):
        # v is the integer 1 only (C7.2); a reply that says notified: true gets no second notice (C7.3's table).
        self.assertIn("call.v is not integer or call.v is boolean or call.v != 1", PATTERNS["problems"])
        fallback = AUTOMATIONS["agent_inbox_answer"]["actions"][1]["variables"]["fallback"]
        self.assertIn("status is none or (status >= 500 and not notified)", fallback)
        self.assertIn("status >= 400 and not notified", fallback)

    def test_rest_commands(self):
        for name, url in (("agent_inbox_answer", "agent_inbox_answer_url"), ("agent_inbox_report", "agent_inbox_report_url")):
            command = PACKAGE["rest_command"][name]
            self.assertEqual((command["url"], command["method"], command["timeout"], command["verify_ssl"], command["content_type"]),
                             (url, "post", 20, True, "application/json"))
            self.assertEqual(command["headers"], {"X-Agent-Inbox-Secret": "agent_inbox_secret"})
            self.assertIsInstance(command["headers"]["X-Agent-Inbox-Secret"], Secret)
        for key in ('"v": 1', '"action": action', '"reply_text": reply_text', '"action_data": action_data', '"user_id": user_id',
                    '"source_device_id": source_device_id', '"source_device_name": source_device_name'):
            self.assertIn(key, PACKAGE["rest_command"]["agent_inbox_answer"]["payload"])

    def test_nonce_carriers_keep_no_traces_and_queue(self):
        for config in (SCRIPT, AUTOMATIONS["agent_inbox_webhook"], AUTOMATIONS["agent_inbox_answer"]):
            self.assertEqual((config["trace"], config["mode"]), ({"stored_traces": 0}, "queued"))

    def test_secrets_match_the_example(self):
        used = set(re.findall(r"!secret (\w+)", PACKAGE_FILE.read_text()))
        self.assertEqual(used, set(load(HA / "secrets.example.yaml")))
        self.assertEqual(used, {"agent_inbox_webhook_id", "agent_inbox_answer_url", "agent_inbox_report_url",
                                "agent_inbox_secret", "agent_inbox_notify_action"})

    def test_nothing_unsafe(self):
        text = PACKAGE_FILE.read_text()
        self.assertNotIn("verify_ssl: false", text)
        # the one address in the package is the link pattern's own origin; every other lives in secrets.yaml
        self.assertEqual(re.findall(r"https?://\S+", text), [r"https://inbox\.hera\.lan/(?:item/[0-9a-f]{16}|stream)\Z'"])


_IS_NUMERIC = re.compile(r"^[+-]?(?!0\d)\d*(?:\.\d*)?$")
TYPED_LOOKING = ("42", "1.50", "True", "None", "-0", " 42 ", "1234567890123456")
TAG, GROUP = "1234567890123456", "6543210987654321"


def ha_typed(render):
    """A stand-in for Home Assistant's reading of a rendered value, as recalled from its template engine: stripped,
    then a Python literal becomes its value, unless it is a string, a complex number, or a number not in plain digits."""
    render = render.strip()
    try:
        result = ast.literal_eval(render)
    except (ValueError, TypeError, SyntaxError, MemoryError):
        return render
    if isinstance(result, (str, complex)) or (isinstance(result, (int, float)) and not isinstance(result, bool)
                                              and not _IS_NUMERIC.match(render)):
        return render
    return result


@unittest.skipUnless(jinja2, "jinja2 is not importable")
class RenderTests(unittest.TestCase):
    """The package's Jinja, run in jinja2 with ha_typed after each rendered value: values that look typed stay strings."""

    def setUp(self):
        self.env = jinja2.Environment()
        self.env.filters["to_json"] = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        self.env.filters["from_json"] = json.loads
        self.env.filters["regex_match"] = lambda value, find="": re.match(find, str(value)) is not None

    def render(self, value, variables):
        """Home Assistant's render of a service call's data, or of a variables block, with ha_typed."""
        if isinstance(value, str):
            return ha_typed(self.env.from_string(value).render(**variables))
        if isinstance(value, dict):
            return {key: self.render(item, variables) for key, item in value.items()}
        return value

    def variables(self, block, variables):
        out = dict(variables)
        for key, value in block.items():
            out[key] = self.render(value, out)
        return out

    def payload(self, name, data):
        """What a rest_command posts for the service data `data`: its payload, rendered without typing."""
        return json.loads(self.env.from_string(PACKAGE["rest_command"][name]["payload"]).render(**data))

    def test_an_answer_reaches_hera_as_it_was(self):
        call = AUTOMATIONS["agent_inbox_answer"]["actions"][0]
        for reply in (*TYPED_LOOKING, "plain words", None):
            with self.subTest(reply=reply):
                event = {"action": f"AINBOX:{TAG}:reply:IQ1fYFGJ1gIYLRsnaQhxhg", "reply_text": reply,
                         "action_data": {"tag": TAG}, "sourceDeviceID": GROUP, "sourceDeviceName": "42"}
                trigger = {"event": {"data": event, "context": {"user_id": "1" * 32}}}
                sent = self.payload("agent_inbox_answer", self.render(call["data"], {"trigger": trigger}))
                self.assertEqual(sent, {"v": 1, "action": event["action"], "reply_text": reply, "action_data": {"tag": TAG},
                                        "user_id": "1" * 32, "source_device_id": GROUP, "source_device_name": "42"})

    def test_a_report_keeps_its_tag(self):
        refusal = SCRIPT["sequence"][0]["then"][0]["data"]
        for tag, expected in ((TAG, TAG), ("not-a-tag", None)):
            with self.subTest(tag=tag):
                data = self.render(refusal, {"call": {"v": 1, "op": "clear", "tag": tag}, "problems": ["level"],
                                             "tag_re": PATTERNS["tag_re"]})
                self.assertEqual(self.payload("agent_inbox_report", data),
                                 {"v": 1, "kind": "invalid_call", "detail": "refused: level", "tag": expected})
        failures = AUTOMATIONS["agent_inbox_notify_failures"]["actions"][0]["data"]
        for name, level, kind in (("homeassistant.components.mobile_app.notify", "WARNING", "rate_limited"),
                                  ("homeassistant.components.script.agent_inbox_notify", "WARNING", "notify_failed"),
                                  ("homeassistant.components.automation.agent_inbox_answers", "ERROR", "notify_failed")):
            with self.subTest(name=name):
                trigger = {"event": {"data": {"name": name, "level": level, "message": ["42"]}}}
                self.assertEqual(self.payload("agent_inbox_report", self.render(failures, {"trigger": trigger})),
                                 {"v": 1, "kind": kind, "detail": "42", "tag": None})

    def test_a_notification_keeps_its_strings(self):
        sequence = SCRIPT["sequence"]
        for text in TYPED_LOOKING:
            for title in (text, ""):
                with self.subTest(text=text, title=title):
                    call = {"v": 1, "op": "notify", "title": title, "body": text, "level": "passive", "tag": TAG,
                            "group": GROUP, "url": f"https://inbox.hera.lan/item/{TAG}", "action_data": {"tag": TAG}, "buttons": []}
                    scope = self.variables(sequence[2]["variables"], {"call": call})
                    branch = sequence[3]["then" if title else "else"][0]
                    data = self.render(branch["data"], scope)
                    expected = {"message": text, "data": {"push": {"interruption-level": "passive", "sound": "none"},
                                                          "tag": TAG, "group": GROUP, "url": f"https://inbox.hera.lan/item/{TAG}",
                                                          "action_data": {"tag": TAG}, "actions": []}}
                    self.assertEqual(data, {"title": title, **expected} if title else expected)

    def test_a_clear_and_a_fallback_keep_their_tag(self):
        clear = SCRIPT["sequence"][1]["then"][0]["data"]
        self.assertEqual(self.render(clear, {"call": {"v": 1, "op": "clear", "tag": TAG}}),
                         {"message": "clear_notification", "data": {"tag": TAG}})
        actions = AUTOMATIONS["agent_inbox_answer"]["actions"]
        trigger = {"event": {"data": {"action": f"AINBOX:{TAG}:1:IQ1fYFGJ1gIYLRsnaQhxhg"}}}
        scope = self.variables(actions[1]["variables"], {"trigger": trigger, "result": {"status": 502, "content": "Bad Gateway"}})
        self.assertEqual(self.render(actions[2]["then"][0]["data"], scope),
                         {"message": "Not sent: hera did not answer",
                          "data": {"tag": TAG, "push": {"interruption-level": "passive", "sound": "none"}}})

    def test_the_answer_automation_keeps_what_its_condition_says(self):
        # C7.3: an identifier of the inbox's is kept, Mark read and Done for now among them; Later, any other
        # notification's action and an action that is no string are dropped. A template condition holds when its
        # render is `true`.
        automation = AUTOMATIONS["agent_inbox_answer"]
        (condition,) = automation["conditions"]
        nonce = "IQ1fYFGJ1gIYLRsnaQhxhg"
        for action, kept in ((f"AINBOX:{TAG}:read:{nonce}", True), (f"AINBOX:{TAG}:done:{nonce}", True),
                             (f"AINBOX:{TAG}:1:{nonce}", True), (f"AINBOX:{TAG}:reply:{nonce}", True),
                             (f"AINBOX:{TAG}:later:{nonce}", False), ("ID_CHECK", False),
                             (f"AINBOX:{TAG}:read:{nonce}\n", False), (42, False), (None, False),
                             ({"action": f"AINBOX:{TAG}:read:{nonce}"}, False)):
            with self.subTest(action=action):
                scope = {**automation["variables"], "trigger": {"event": {"data": {"action": action}}}}
                self.assertIs(self.render(condition["value_template"], scope), kept)
        with self.subTest(action="absent"):
            scope = {**automation["variables"], "trigger": {"event": {"data": {}}}}
            self.assertIs(self.render(condition["value_template"], scope), False)

    def test_the_fallback_step_reads_notified_as_c7_3_says(self):
        # C7.3's table: the automation's own line for a response, and none where hera said `"notified": true`, which
        # only the JSON `true` of a JSON object is. `result` is what `rest_command` gives with `response_variable`;
        # an action that failed leaves it undefined (`continue_on_error`).
        did_not_answer, refused = "Not sent: hera did not answer", "Not sent: hera refused the answer"
        actions = AUTOMATIONS["agent_inbox_answer"]["actions"]
        trigger = {"event": {"data": {"action": f"AINBOX:{TAG}:1:IQ1fYFGJ1gIYLRsnaQhxhg"}}}
        for result, line in (({"status": 403, "content": {"error": {"code": "ha_user"}, "notified": False}}, refused),
                             ({"status": 409, "content": {"error": {"code": "nonce_used"}, "notified": True}}, None),
                             ({"status": 202, "content": {"status": "accepted", "notified": False}}, None),
                             ({"status": 503, "content": {"error": {"code": "writes_disabled"}, "notified": True}}, None),
                             ({"status": 503, "content": {"notified": "true"}}, did_not_answer),
                             ({"status": 429, "content": {"notified": 1}}, refused),
                             ({"status": 404, "content": {"error": {"code": "not_found"}}}, refused),
                             ({"status": 500, "content": '{"notified": true}'}, did_not_answer),
                             ({"status": 200, "content": ""}, None),
                             ({"status": None, "content": {"notified": True}}, did_not_answer),
                             (None, did_not_answer)):
            with self.subTest(result=result):
                given = {"trigger": trigger} if result is None else {"trigger": trigger, "result": result}
                scope = self.variables(actions[1]["variables"], given)
                self.assertEqual(scope["fallback"], line or "")
                (sends,) = actions[2]["if"]
                self.assertIs(self.render(sends["value_template"], scope), line is not None)
                if line:
                    self.assertEqual(self.render(actions[2]["then"][0]["data"], scope),
                                     {"message": line, "data": {"tag": TAG, "push": {"interruption-level": "passive",
                                                                                     "sound": "none"}}})


if __name__ == "__main__":
    unittest.main()
