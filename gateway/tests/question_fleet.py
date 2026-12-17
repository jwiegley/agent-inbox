"""A real Pi in the disposable web fixture fleet, with a scripted provider."""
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
from tests.livebuilds import pi_agent_dir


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
        fleet.end_goal_draft(cfg)
        return
    if action in ('result', 'privacy'):
        record, = directory.glob('*.jsonl')
        entries = [json.loads(line) for line in record.read_bytes().split(b'\n')[:-1]]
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
    params = {'question': 'Pick a sample', 'options': [{'title': 'Alpha'}, {'title': 'Beta'}], 'allowFreeform': False}
    if action == 'private':
        params['question'] = 'Pick a sample private-probe-prompt'
    if action in ('mixed', 'private'):
        params = {'questions': [{**params, 'allowMultiple': True}, {'question': 'Sample notes'}], 'allowComment': True}
    (temp/'script').write_text(json.dumps({'queue': [{'call': {'name': 'ask_user', 'args': params}}]}))
    keep = dict(HOME=str(temp), PATH=str(temp)+os.pathsep+os.environ['PATH'], TMUX_TMPDIR=str(cfg.tmux_tmpdir),
                TMPDIR=str(temp), TERM='xterm-256color', LANG='en_US.UTF-8', AGENTDECK_INSTANCE_ID=fixture.id,
                **{"PI_CODING_AGENT_DIR": pi_agent_dir(temp/'agent')}, PI_AI_FAUX=str(faux), PI_QUESTION_HOST='hera',
                FAUX_LOG=str(temp/'log'), FAUX_SCRIPT=str(temp/'script'))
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
