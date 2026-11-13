#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if grep -rniE '✨|🎉|🤖|AI summary|Great job|Awesome|Oops|all caught up|Inbox zero' AgentInbox AgentInboxCore/Sources; then exit 1; fi
if grep -rn 'LocalizedStringKey(' AgentInbox; then exit 1; fi
if grep -rln 'markdown:' AgentInbox | grep -v 'MarkdownView.swift'; then exit 1; fi
# Every line John reads is a member of Lines drawn with Text(verbatim:) (C11.0; M32): no string literal, plain or raw, as
# the first argument of Text, Button, Label, .navigationTitle, .accessibilityLabel or .accessibilityHint, labelled or not,
# as `Text(verbatim: "Reply")` would be. A line whose literal is an identifier, never shown, says so with `copy-ok:` and why.
literal='(\<(Text|Button|Label)|\.(navigationTitle|accessibilityLabel|accessibilityHint))\([[:space:]]*([[:alpha:]]+:[[:space:]]*)?#*"'
if grep -rnE "$literal" AgentInbox | grep -v 'copy-ok:'; then exit 1; fi
echo "copy ok"
