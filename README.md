# agent-inbox

The agent inbox: a web app through which John answers his AI coding sessions' questions and watches his fleet, from his phone or his Mac, and the gateway on hera that feeds it. The designs are `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` (the web app) and `docs/superpowers/specs/2026-11-07-agent-inbox-design.md` (the gateway and the whole; its native-app sections are superseded); the contracts between the parts are `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`.

Parts: `gateway/` (Python, hera), `web/` (TypeScript and Preact: the page and its service worker), `tools/` (`inbox-declare`), `homeassistant/` (the notifier script and automations), and the changes to the director's code and the stewards' text, which land in their own repositories.

The native iPhone, iPad and Mac app that the web app replaced, with its build tooling, is kept at the tag `native-final` and the branch `archive/native`.
