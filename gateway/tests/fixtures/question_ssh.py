"""Disposable remote Pi for test_questionbridge_live. No access to fleet sessions."""
import json
import os
import runpy
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path


def exercise(root, config):
    for name, content in config['files'].items():
        assert Path(name).name == name
        (root/name).write_text(content)
    pi_agent_dir = runpy.run_path(str(root/'livebuilds.py'))['pi_agent_dir']
    deck = config['deck']
    catalog = json.dumps(dict(id=deck, title='Fixture', tool='pi', tmux_session='fixture'))
    for name, command in [('agent-deck', 'echo '+shlex.quote(catalog)),
                          ('pi-question-client', f'exec python3 -I {root}/question_client.py "$@"')]:
        (root/name).write_text('#!/bin/sh\n'+command+'\n')
        (root/name).chmod(0o700)
    pi = Path(shutil.which('pi')).resolve()
    faux = pi.parents[1]/'lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/dist/providers/faux.js'
    assert faux.is_file()
    env = dict(HOME=str(root), PATH=str(root)+os.pathsep+os.environ['PATH'], TMUX_TMPDIR=str(root),
               TMPDIR=str(root), TERM='xterm-256color', LANG='en_US.UTF-8', AGENTDECK_INSTANCE_ID=deck,
               **{"PI_CODING_AGENT_DIR": pi_agent_dir(root/'agent')}, PI_AI_FAUX=str(faux), PI_QUESTION_HOST=config['host'],
               FAUX_LOG=str(root/'log'), FAUX_SCRIPT=str(root/'script'))
    for name in ('record', 'project'):
        (root/name).mkdir()
    (root/'script').write_text(json.dumps({'queue': [{'call': {'name': 'ask_user', 'args': config['params']}}]}))

    def tmux(*args):
        return subprocess.check_output(['tmux', '-u', *args], env=env, timeout=8, text=True, cwd=root/'project')

    def entries():
        record = next((root/'record').glob('*.jsonl'), None)
        return [json.loads(line) for line in record.read_bytes().split(b'\n')[:-1]] if record else []

    def until(predicate):
        for _ in range(150):
            if predicate():
                return
            time.sleep(.2)
        raise AssertionError('isolated remote Pi did not reach the expected state')

    try:
        tmux('new-session', '-d', '-s', 'fixture', '-x', '120', '-y', '50', 'pi', '--offline', '--no-approve',
             '--no-context-files', '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-mcp',
             '-e', str(root/'index.ts'), '-e', str(root/'goal_state_faux.ts'), '--provider', 'faux', '--model',
             'faux-1', '--session-dir', str(root/'record'))
        until(lambda: 'faux-1' in tmux('capture-pane', '-p', '-t', '=fixture:'))
        tmux('send-keys', '-t', '=fixture:', '-l', 'Ask the fixture question')
        time.sleep(.6)
        tmux('send-keys', '-t', '=fixture:', 'Enter')
        until(lambda: any(e.get('customType') == 'agent-inbox.open.v1' for e in entries()))
        print(json.dumps([str(root), entries()]), flush=True)
        until(lambda: any(e.get('message', {}).get('role') == 'toolResult' for e in entries()))
        print(json.dumps(entries()), flush=True)
    finally:
        subprocess.run(['tmux', 'kill-server'], env=env, timeout=10, capture_output=True)


with tempfile.TemporaryDirectory(dir='/tmp', prefix='aq-') as tmp:
    exercise(Path(tmp), json.load(sys.stdin))
