# agent-inbox

The agent inbox: a native iOS and iPadOS app through which John answers his AI coding sessions' questions and watches his fleet, and the gateway on hera that feeds it. The design is `docs/superpowers/specs/2026-11-07-agent-inbox-design.md` (approved 2026-11-07); its research lives in the Obsidian vault folder `agent-inbox-app-design-research-20261107/`. Plans are under `docs/superpowers/plans/`.

Parts: `gateway/` (Python, hera), `app/` (Swift, iPhone and iPad), `tools/` (the refresh script and its LaunchAgent, and `inbox-declare`), `homeassistant/` (the notifier script and automations), and the changes to the director's code and the stewards' text, which land in their own repositories.
