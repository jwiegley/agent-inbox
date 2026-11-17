"""The Home Assistant package's own templates, rendered as Home Assistant renders them (C4.6; C7.2's "what the fixed
script checks"; C7.3 and C7.4, the bodies the package posts): `homeassistant/packages/agent_inbox.yaml`, read from
the package file, so that a body this module takes is one the script takes, and a body it gives is one the package
posts.

- `problems`: the script's check of a webhook body.
- `link_re_for`: the pattern of the links under an origin, which `problems` and `refusal_payload` take in the place
  of the package's own.
- `answer_payload`: what the answer automation posts to `/v1/ha/answer` for a tap.
- `report_payload` and `refusal_payload`: what the package posts to `/v1/ha/report`, for a failure and for a call
  that the script refused.

Each value of a call's `data` is rendered and then typed as Home Assistant types a rendered value (`ha_typed`), and a
`rest_command`'s payload is rendered untyped, as the package's own tests do it
(`homeassistant/tests/test_ha_package.py`): the three filters and `ha_typed` are copies of that file's, held to it by
`tests/test_fakeha.py`.

The package's `link_re` holds production's origin as a literal (C7.2), so that the script refuses every address but
a page of production's web client. The fleet's gateway has another origin, or none, and with none its links are the
native app's (C7.1): the package's own pattern would refuse every notification it posts. So `problems` and
`refusal_payload` take a `link_re`, which stands in the place of the package's own among the script's variables, and
`link_re_for` gives the one for an origin: the package's literal, character for character, where the origin is
production's. Every other pattern, and the template, are the package's own whichever link pattern is used.

It is development's alone: the fleet's fake Home Assistant and the tests are its only callers. It needs jinja2 and
PyYAML, which production never imports, so both are imported only when a template is rendered."""
import ast
import json
import re
from pathlib import Path

# The package, beside `gateway/` in the checkout this runs from.
PACKAGE = Path(__file__).resolve().parents[3] / "homeassistant" / "packages" / "agent_inbox.yaml"

# The pattern of the native app's links (C7.1), which a gateway with no origin, as one in `addresses` mode, composes.
NATIVE_LINK_RE = r"^agentinbox://(?:item/[0-9a-f]{16}|stream)\Z"

_IS_NUMERIC = re.compile(r"^[+-]?(?!0\d)\d*(?:\.\d*)?$")


class Unavailable(Exception):
    """The package cannot be rendered here: jinja2 or PyYAML is not installed, or the package file is not there."""


def link_re_for(origin: str | None) -> str:
    """The pattern that takes the links a gateway of the origin `origin` composes (C7.1), and no other address:
    `<origin>/item/<tag>` and `<origin>/stream`, the origin escaped so that each of its characters stands for itself,
    in the form of the package's own `link_re`, which this is, character for character, for production's origin
    (C7.2). With no origin, NATIVE_LINK_RE: the native app's links."""
    if origin is None:
        return NATIVE_LINK_RE
    return "^" + re.escape(origin) + r"/(?:item/[0-9a-f]{16}|stream)\Z"


def ha_typed(render):
    """Home Assistant's reading of a rendered value, as the package's own tests recall it from its template engine:
    stripped, then a Python literal becomes its value, unless it is a string, a complex number, or a number not in
    plain digits."""
    render = render.strip()
    try:
        result = ast.literal_eval(render)
    except (ValueError, TypeError, SyntaxError, MemoryError):
        return render
    if isinstance(result, (str, complex)) or (isinstance(result, (int, float)) and not isinstance(result, bool)
                                              and not _IS_NUMERIC.match(render)):
        return render
    return result


class _Package:
    """The package file as read now, `!secret` taken as the secret's name, and a jinja2 environment with Home
    Assistant's filters: `regex_match` as Python's `re.match`, `to_json` and `from_json`. Unavailable when jinja2,
    PyYAML or the package file is missing."""

    def __init__(self) -> None:
        try:
            import jinja2
            import yaml
        except ImportError as err:
            raise Unavailable(f"`{err.name}` cannot be imported: jinja2 and PyYAML are development dependencies of "
                              "the gateway, installed by name into its venv (README.md)") from err

        class Loader(yaml.SafeLoader):
            pass

        Loader.add_constructor("!secret", lambda loader, node: loader.construct_scalar(node))
        try:
            with PACKAGE.open(encoding="utf-8") as file:
                self.yaml = yaml.load(file, Loader=Loader)
        except FileNotFoundError as err:
            raise Unavailable(f"no package file at {PACKAGE}") from err
        env = jinja2.Environment()
        env.filters["to_json"] = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        env.filters["from_json"] = json.loads
        env.filters["regex_match"] = lambda value, find="": re.match(find, str(value)) is not None
        self.env = env
        self.script = self.yaml["script"]["agent_inbox_notify"]

    def automation(self, name: str) -> dict:
        """The package's automation whose `id` is `name`."""
        return next(automation for automation in self.yaml["automation"] if automation["id"] == name)

    def data(self, block: dict, variables: dict) -> dict:
        """A call's `data` as Home Assistant hands it to the action: each template rendered with `variables` and
        typed, and a value that is no template, as YAML's `null`, as it stands."""
        return {key: ha_typed(self.env.from_string(value).render(**variables)) if isinstance(value, str) else value
                for key, value in block.items()}

    def payload(self, command: str, data: dict) -> str:
        """What `rest_command.<command>` posts for the service data `data`: its payload, rendered and not typed."""
        return self.env.from_string(self.yaml["rest_command"][command]["payload"]).render(**data)

    def checked(self, call: object, link_re: str | None = None) -> dict:
        """The script's variables for the webhook body `call`: its patterns, `link_re` where one is given over the
        package's own, before anything is rendered; `call` as the webhook's automation hands it to the script, that
        automation's own `{{ trigger.json }}` rendered and typed; and `problems` as the script's template gives it
        for them, the rendered list read as a Python literal."""
        patterns = dict(self.script["variables"])
        template = patterns.pop("problems")
        if link_re is not None:
            patterns["link_re"] = link_re
        handed = self.data(self.automation("agent_inbox_webhook")["actions"][0]["data"], {"trigger": {"json": call}})
        scope = {**patterns, **handed}
        return {**scope, "problems": ast.literal_eval(self.env.from_string(template).render(**scope))}


def problems(call: object, link_re: str | None = None) -> list[str]:
    """The names that the script's `problems` template gives for `call`, a webhook body as received: `[]` for a body
    the script takes, else what it refuses, such as `keys`, `title` or `button 1`.

    `call` reaches the template as Home Assistant hands it to the script (`_Package.checked`), and the template is
    rendered with the script's own pattern variables beside it. With a `link_re`, that pattern takes the place of
    the package's own among them, for a gateway of another origin than production's (`link_re_for`); with None the
    package's own stands. The package file is read at each call. Unavailable when jinja2, PyYAML or the package file
    is missing."""
    return _Package().checked(call, link_re)["problems"]


def refusal_payload(call: object, link_re: str | None = None) -> str | None:
    """What the script posts to `/v1/ha/report` for `call`, a webhook body it refuses (C7.4's `invalid_call`): the
    `data` of its own refusal step, rendered with its problems and patterns, through `rest_command.agent_inbox_report`'s
    payload, as text; None for a body the script takes, which it reports nothing of. `link_re` is as `problems`'s: the
    pattern a link is read by, the package's own with None. Unavailable as `problems` is."""
    package = _Package()
    scope = package.checked(call, link_re)
    if not scope["problems"]:
        return None
    return package.payload("agent_inbox_report", package.data(package.script["sequence"][0]["then"][0]["data"], scope))


def report_payload(kind: str, detail: str = "") -> str:
    """What `rest_command.agent_inbox_report` posts for a failure that the package reports of itself (C7.4), as
    text: its payload for the kind `kind` and the detail `detail`, each handed over as a rendered value is, typed,
    and the tag `null`, as the failures automation's `data` gives the three. Unavailable as `problems` is."""
    return _Package().payload("agent_inbox_report", {"kind": ha_typed(kind), "detail": ha_typed(detail), "tag": None})


def answer_payload(event: dict, user_id: str | None) -> str:
    """What the answer automation posts to `/v1/ha/answer` for a tap (C7.3), as text: the `data` of its call of
    `rest_command.agent_inbox_answer`, rendered for the event `mobile_app_notification_action` whose data is `event`
    (`action`, and where the tap has them `reply_text`, `action_data`, `sourceDeviceID` and `sourceDeviceName`) and
    whose context names the user `user_id`, through that command's payload. The automation's condition is not asked:
    the caller decides which taps the automation keeps. Unavailable as `problems` is."""
    package = _Package()
    call = package.automation("agent_inbox_answer")["actions"][0]
    trigger = {"event": {"data": event, "context": {"user_id": user_id}}}
    return package.payload("agent_inbox_answer", package.data(call["data"], {"trigger": trigger}))
