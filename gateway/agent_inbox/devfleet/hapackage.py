"""The Home Assistant package's own check of a webhook body (C7.2's "what the fixed script checks"; C4.6): the
`problems` template of `homeassistant/packages/agent_inbox.yaml`, read from the package file and rendered as Home
Assistant renders it, so that a body this module takes is one the script takes.

It is development's alone: the fleet's fake Home Assistant and the tests that check each composed body are its only
callers. It needs jinja2 and PyYAML, which production never imports, so both are imported only when `problems` is
called."""
import ast
import json
import re
from pathlib import Path

# The package, beside `gateway/` in the checkout this runs from.
PACKAGE = Path(__file__).resolve().parents[3] / "homeassistant" / "packages" / "agent_inbox.yaml"


class Unavailable(Exception):
    """The package cannot be rendered here: jinja2 or PyYAML is not installed, or the package file is not there."""


def problems(call: object) -> list[str]:
    """The names that the script's `problems` template gives for `call`, a webhook body as received: `[]` for a body
    the script takes, else what it refuses, such as `keys`, `title` or `button 1`.

    The template is rendered with the script's own pattern variables beside `call`, and with Home Assistant's
    filters as the package's own tests give them (`homeassistant/tests/test_ha_package.py`): `regex_match` as
    Python's `re.match`, `to_json` and `from_json`. The rendered list is read as a Python literal. The package file
    is read at each call, `!secret` taken as the secret's name. Unavailable when jinja2, PyYAML or the package file
    is missing."""
    try:
        import jinja2
        import yaml
    except ImportError as err:
        raise Unavailable(f"`{err.name}` cannot be imported: jinja2 and PyYAML are development dependencies of the "
                          "gateway, installed by name into its venv (README.md)") from err

    class Loader(yaml.SafeLoader):
        pass

    Loader.add_constructor("!secret", lambda loader, node: loader.construct_scalar(node))
    try:
        with PACKAGE.open(encoding="utf-8") as file:
            package = yaml.load(file, Loader=Loader)
    except FileNotFoundError as err:
        raise Unavailable(f"no package file at {PACKAGE}") from err
    variables = dict(package["script"]["agent_inbox_notify"]["variables"])
    template = variables.pop("problems")
    env = jinja2.Environment()
    env.filters["to_json"] = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    env.filters["from_json"] = json.loads
    env.filters["regex_match"] = lambda value, find="": re.match(find, str(value)) is not None
    return ast.literal_eval(env.from_string(template).render(**variables, call=call))
