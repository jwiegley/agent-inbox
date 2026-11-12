#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if grep -rniE '✨|🎉|🤖|AI summary|Great job|Awesome|Oops|all caught up|Inbox zero' AgentInbox AgentInboxCore/Sources; then exit 1; fi
if grep -rn 'LocalizedStringKey(' AgentInbox; then exit 1; fi
if grep -rln 'markdown:' AgentInbox | grep -v 'MarkdownView.swift'; then exit 1; fi
echo "copy ok"
