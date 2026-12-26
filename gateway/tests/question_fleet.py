"""A real Pi in the disposable web fixture fleet, with a scripted provider.

Its question is pi-ask-user's (`single`, `freeform`, `mixed`, `private`, `series`; the build that
AGENT_INBOX_ASK_LIVE_EXT names; `freeform` is `single` that also takes typed words, as pi-ask-user's questions do by
default, CC-226; `told` is that with a context which tells words for the chat, CC-274; `series` is a call of three questions of one choice each under a heading, which take typed words and a
skip, as its calls of several do by default, CC-246), or, for `warden`, pi-warden's of a bash call that a rule of its own
holds for confirmation (CC-222): the running system's build, or the one that AGENT_INBOX_WARDEN_LIVE_EXT names
(`tests.livebuilds`), opened through the bridge as PI_QUESTION_WARDEN asks. `result` says what came of the question:
the call's result, or pi-warden's decision with whether its call ran."""
import dataclasses
import hashlib
import json
import sqlite3
import os
import shlex
import shutil
import sys
import tempfile
import time
from pathlib import Path

from agent_inbox.config import load_config
from agent_inbox.devfleet import fleet
from agent_inbox.questionbridge import OPEN, CLOSE
from agent_inbox.questionowners import DECISION
from tests.livebuilds import live_build, pi_agent_dir

# pi-warden's rule for the fixture's call: a bash command that names the fixture's file waits for confirmation
WARDEN_RULE = dict(id='fixture', pattern='question_fixture', severity='confirm', action='dialog')
WARDEN_CONFIG = dict(enabled=True, typesafe=False, mode='confirm', action=dict(commandRules=[WARDEN_RULE]))
WARDEN_CALL = {'command': 'printf x >> question_fixture'}
# How long a stop waits for hera to settle an answer that the fixture's Pi took, and how often it looks (`settled`).
SETTLE_WAIT_S, SETTLE_EVERY_S = 30.0, 0.5


def settled(cfg, directory: Path, identity: str) -> None:
    """Before the fixture's Pi goes: where its record holds the result of an answer that the bridge delivered,
    hera's item of that question is waited for, SETTLE_WAIT_S at the most, until it is neither `sending` nor
    `uncertain`. The bridge reads the record for the result for a while after its submit (`executors.direct`,
    CONFIRM_S), and where that ends first, at each reader round after it (`direct.reconcile`). A stop that came as
    the result was written took the record from both and left the item `uncertain`, a row under the same words in
    the next case's list (CC-226's first browser run, webkit-phone)."""
    from agent_inbox.questionbridge import digest
    from agent_inbox.shape.piask import native_id
    bindings = []
    for record in directory.glob('*.jsonl') if directory.exists() else ():
        for line in record.read_bytes().split(b'\n')[:-1]:
            entry = json.loads(line)
            message = entry.get('message', {})
            if entry.get('customType') == DECISION:  # pi-warden's decision, by its receipt
                bindings.append(entry['data']['receipt']['binding'])
            elif message.get('role') == 'toolResult' and 'binding' in (message.get('details') or {}).get('inbox', {}):
                bindings.append(message['details']['inbox']['binding'])  # pi-ask-user's result, its receipt beside it
    ids = [native_id(identity, 'broker:' + digest(binding)) for binding in bindings]
    until = time.monotonic() + SETTLE_WAIT_S
    while ids and time.monotonic() < until:
        with sqlite3.connect(cfg.store_path.as_uri() + '?mode=ro', uri=True) as db:
            states = [row[0] for row in db.execute(
                f"SELECT state FROM items WHERE id IN ({','.join('?' * len(ids))})", ids)]
        if not any(state in ('sending', 'uncertain') for state in states):
            return
        time.sleep(SETTLE_EVERY_S)


def main(state: Path, action: str):
    cfg = load_config('dev', state)
    fleet._development(cfg)
    assert cfg.tmux_tmpdir == state/'tmux' and cfg.tmux_tmpdir.is_dir()
    # Each invocation is a standalone fixture process. Reuse the development
    # fleet's Pi lifecycle, but not the host-wide lease of a concurrent goal run.
    identity = hashlib.sha256(os.fsencode(state)).hexdigest()[:8] + '-1794100000'
    fleet.GOAL_DRAFT = dataclasses.replace(fleet.GOAL_DRAFT, id=identity)
    fixture = fleet.GOAL_DRAFT
    target = fleet._target(fixture)
    doc = fleet._fleet_doc(cfg)
    directory = fleet._goal_directory(cfg)
    if action == 'stop':
        settled(cfg, directory, identity)
        fleet.end_goal_draft(cfg)
        return
    if action in ('result', 'privacy'):
        record, = directory.glob('*.jsonl')
        entries = [json.loads(line) for line in record.read_bytes().split(b'\n')[:-1]]
        decisions = [e['data'] for e in entries if e.get('customType') == DECISION]
        if decisions:  # pi-warden's question: its decision, and whether the call it held then ran, in Pi's own cwd
            decision, = decisions
            cwd, = [Path(e['cwd']) for e in entries if e.get('type') == 'session']
            ran = (cwd/'question_fixture').read_text() if (cwd/'question_fixture').exists() else None
            print(decision['outcome'] + {'x': ' and ran', None: ' and did not run'}.get(ran, ' and ran ' + repr(ran)))
            return
        messages = [e['message'] for e in entries if e.get('message', {}).get('role') == 'toolResult']
        if not messages:
            return
        assert len(messages) == 1 and messages[0]['details'].get('inbox')
        assert any(e.get('customType') == CLOSE for e in entries)
        if action == 'privacy':
            from agent_inbox.questionbridge import digest
            from agent_inbox.shape.piask import native_id
            item_id = native_id(identity, 'broker:' + digest(messages[0]['details']['inbox']['binding']))
            with sqlite3.connect(cfg.store_path.as_uri() + '?mode=ro', uri=True) as db:
                status = db.execute("SELECT a.state, i.positron FROM answers a JOIN items i ON a.target=i.id "
                                    "WHERE i.id=?", (item_id,)).fetchall()
                if status != [('recorded', 1)]:
                    return
                for table in ('answers', 'audit', 'ha_queue', 'notifications'):
                    assert all('private-probe-' not in str(row) for row in db.execute(f'SELECT * FROM {table}')), table
            assert b'private-probe-' not in (state/'gateway.log').read_bytes()
            print('recorded and withheld')
            return
        print(messages[0]['content'][0]['text'])
        return
    assert not fleet._goal_runs(cfg) and not any(s['id'] == fixture.id for s in doc['sessions'])
    assert not directory.exists()
    directory.mkdir(parents=True, mode=0o700)
    temp = Path(tempfile.mkdtemp(dir=state, prefix='direct-'))
    pi = Path(shutil.which('pi')).resolve()
    faux = pi.parents[1]/'lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/dist/providers/faux.js'
    warden = action == 'warden'
    if warden:
        ext = Path(live_build('pi-warden', 'share/pi-packages/pi-warden/extensions/index.js',
                              'AGENT_INBOX_WARDEN_LIVE_EXT')).resolve(strict=True)
        assert faux.is_file() and (ext.parents[1]/'dist/question-owners.js').is_file()
    else:
        ext = Path(os.environ['AGENT_INBOX_ASK_LIVE_EXT']).resolve(strict=True)
        assert faux.is_file() and (ext.parent/'broker.ts').is_file()
    at = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    row = dict(id=fixture.id, title=fixture.title, path=str(state/'fleet'), group=fixture.group, tool='pi',
               status='running', tmux_session=target, last_activity_at=at, viewers=[], profile='default')
    deck = temp/'agent-deck'
    if action == 'private':
        row['group'] = 'Positron'
    deck.write_text('#!/bin/sh\necho '+shlex.quote(json.dumps(row))+'\n')
    deck.chmod(0o700)
    params = {'question': 'Pick a sample', 'options': [{'title': 'Alpha'}, {'title': 'Beta'}],
              'allowFreeform': action in ('freeform', 'told')}
    if action == 'told':
        params['context'] = 'It needs a chat message. Dismiss this dialog and type: I approve the sample.'
    if action == 'private':
        params['question'] = 'Pick a sample private-probe-prompt'
    if action in ('mixed', 'private'):
        params = {'questions': [{**params, 'allowMultiple': True}, {'question': 'Sample notes'}], 'allowComment': True}
    if action == 'series':
        params = {'question': 'Three things to settle', 'questions': [
            {'question': words, 'options': [{'title': title} for title in titles]} for words, titles in (
                ('Which colour?', ('Red', 'Blue')), ('Which size?', ('Small', 'Large', 'Any')),
                ('Which day?', ('Monday', 'Friday')))]}
    call = {'name': 'bash', 'args': WARDEN_CALL} if warden else {'name': 'ask_user', 'args': params}
    (temp/'script').write_text(json.dumps({'queue': [{'call': call}]}))
    if warden:  # pi-warden's own config, in the agent directory that it reads (which pi_agent_dir then takes as it is)
        (temp/'agent'/'pi-warden').mkdir(parents=True)
        (temp/'agent'/'pi-warden'/'config.json').write_text(json.dumps(WARDEN_CONFIG))
    keep = dict(HOME=str(temp), PATH=str(temp)+os.pathsep+os.environ['PATH'], TMUX_TMPDIR=str(cfg.tmux_tmpdir),
                TMPDIR=str(temp), TERM='xterm-256color', LANG='en_US.UTF-8', AGENTDECK_INSTANCE_ID=fixture.id,
                **{"PI_CODING_AGENT_DIR": pi_agent_dir(temp/'agent')}, PI_AI_FAUX=str(faux), PI_QUESTION_HOST='hera',
                FAUX_LOG=str(temp/'log'), FAUX_SCRIPT=str(temp/'script'),
                **({'PI_QUESTION_WARDEN': '1'} if warden else {}))
    argv = ['env', '-i', *(f'{name}={value}' for name, value in keep.items()), 'pi', '--offline', '--no-approve',
            '--no-context-files', '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-mcp', '-e', str(ext),
            '-e', str(Path(__file__).parent/'fixtures/goal_state_faux.ts'), '--provider', 'faux', '--model', 'faux-1',
            '--session-dir', str(directory)]
    fleet._tmux(cfg, 'new-session', '-d', '-s', target, '-x', '120', '-y', '50', '-c', str(temp), *argv).check_returncode()
    until = time.monotonic()+25
    while 'faux-1' not in fleet._pane_text(cfg, fixture):
        assert time.monotonic() < until, 'no faux provider'
        time.sleep(.15)
    fleet._tmux(cfg, 'send-keys', '-t', '='+target+':', '-l', 'Ask the fixture question').check_returncode()
    time.sleep(.6)
    fleet._tmux(cfg, 'send-keys', '-t', '='+target+':', 'Enter').check_returncode()
    while not any(OPEN in p.read_text() for p in directory.glob('*.jsonl')):
        assert time.monotonic() < until, 'no broker'
        time.sleep(.15)
    doc['sessions'].append(row)
    doc['outputs'][fixture.id] = {'content': fixture.response, 'timestamp': at}
    fleet._write_doc(cfg, doc)


if __name__ == '__main__':
    main(Path(sys.argv[1]), sys.argv[2])
