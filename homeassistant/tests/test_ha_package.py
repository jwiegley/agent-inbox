"""H1's package against the contracts' patterns and rules (C7.2, C7.3, C7.5)."""
import re
import unittest
from pathlib import Path

import yaml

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


ACTION_VECTORS = (  # C7.5: (identifier, valid for the script, valid for the answer automation)
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:A:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:reply:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:later:IQ1fYFGJ1gIYLRsnaQhxhg", True, False),
    ("AINBOX:2805C8D5D9DFCC11:1:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:yes:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:0:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxh", False, False),
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg:x", False, False))
LINK_VECTORS = (("agentinbox://item/2805c8d5d9dfcc11", True), ("agentinbox://stream", True),
                ("agentinbox://item/2805c8d5d9dfcc1", False), ("agentinbox://item/2805c8d5d9dfcc11?x=1", False),
                ("https://example.com/", False))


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
        for name, value in (("tag_re", "2805c8d5d9dfcc11"), ("group_re", "health"), ("link_re", "agentinbox://stream"),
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
        call = automation["actions"][0]
        self.assertEqual((call["action"], call["response_variable"], call["continue_on_error"]),
                         ("rest_command.agent_inbox_answer", "result", True))
        self.assertEqual(set(call["data"]), {"action", "reply_text", "action_data", "user_id", "source_device_id", "source_device_name"})
        self.assertIn("trigger.event.context.user_id", call["data"]["user_id"])
        text = PACKAGE_FILE.read_text()
        for line in ("Not sent: hera did not answer", "Not sent: hera refused the answer"):
            self.assertEqual(text.count(line), 1)

    def test_notify_failures_are_reported(self):
        automation = AUTOMATIONS["agent_inbox_notify_failures"]
        self.assertEqual(automation["triggers"], [{"trigger": "event", "event_type": "system_log_event",
                                                   "event_data": {"name": "homeassistant.components.mobile_app.notify"}}])
        self.assertEqual(automation["actions"][0]["action"], "rest_command.agent_inbox_report")
        self.assertIn("rate_limited", automation["actions"][0]["data"]["kind"])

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
        self.assertIsNone(re.search(r"https?://", text))  # addresses live in secrets.yaml


if __name__ == "__main__":
    unittest.main()
