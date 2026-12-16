"""Scripted real Pi, private tmux server, fake deck catalog, real question helper."""
import asyncio
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest

from agent_inbox import questionbridge as bridge
from agent_inbox.canonical import canonical_json
from tests.test_goal_dialogs_live import Pane
from tests.test_goal_live import NAME
from tests.test_piasks import SID
from tests.test_typed_ask_live import parts

pytestmark = pytest.mark.hera


@pytest.fixture
def managed_pane(tmp_path, request):
    found = parts()
    helper = Path(found[2]).with_name('question_client.py')
    if not helper.exists():
        pytest.skip('needs the question-enabled fork via AGENT_INBOX_ASK_LIVE_EXT')
    owner = getattr(request, 'param', 'ask_user')
    warden = None
    if owner == 'goal':
        from tests.test_goal_dialogs_live import parts as goal_parts
        found = goal_parts()
    elif owner == 'warden':
        from tests.test_warden_live import parts as warden_parts
        found = warden_parts()
        rule = dict(id='fixture', pattern='question_fixture', severity='confirm', action='dialog')
        warden = dict(enabled=True, typesafe=False, mode='confirm', action=dict(commandRules=[rule]))
    commands = tmp_path/'bin'
    commands.mkdir()
    catalog = json.dumps(dict(id=SID, title='Synthetic question', tool='pi', tmux_session=NAME))
    program = shlex.join([sys.executable, '-I', str(helper)])
    for name, command in [('agent-deck', f'echo {shlex.quote(catalog)}'),
                          ('pi-question-client', f'exec {program} "$@"')]:
        script = commands/name
        script.write_text(f'#!/bin/sh\n{command}\n')
        script.chmod(0o700)
    with tempfile.TemporaryDirectory(dir='/tmp', prefix='aq-') as td:
        env = dict(PATH=str(commands)+os.pathsep+os.environ['PATH'], TMUX_TMPDIR=td,
                   PI_QUESTION_HOST='hera', AGENTDECK_INSTANCE_ID=SID, PI_QUESTION_WARDEN='1')
        try:
            yield Pane(tmp_path/'pi', td, found, extra_env=env, warden=warden), str(commands/'pi-question-client')
        finally:
            subprocess.run(['tmux', 'kill-server'], env={**os.environ, 'TMUX_TMPDIR': td, 'TMUX': ''},
                           timeout=20, capture_output=True)


def tail(pane):
    record = next((pane.root/SID).glob('*.jsonl'), None)
    return record.read_bytes().split(b'\n')[:-1] if record else []


def request(helper, op, bound, **more):
    wire = canonical_json(dict(op=op, binding=bound, **more))
    proc = subprocess.run([helper], input=wire, capture_output=True, timeout=6, check=True)
    return bridge.decode(proc.stdout)


def test_controlled_send_loses_after_inspection(managed_pane, monkeypatch):
    """A retained, apparently safe look cannot license Enter after publication."""
    from types import SimpleNamespace
    from agent_inbox.executors.questionlock import permit

    pane, helper = managed_pane
    monkeypatch.setenv('PATH', str(Path(helper).parent)+os.pathsep+os.environ['PATH'])
    session = SimpleNamespace(id=SID, host='hera', tool='pi')
    ctx = SimpleNamespace(question_hosts={'hera'})
    sent = []

    async def dispatch():
        async with permit(ctx, session) as ready:
            if ready:
                sent.append('Enter')

    asyncio.run(dispatch())
    assert sent == ['Enter']
    sent.clear()
    pane.arm(('ask_user', {'question': 'Inspect the fixture?', 'options': [{'title': 'Yes'}, {'title': 'No'}]}))
    pane.say('Ask the fixture question')
    pane.wait(lambda: opening(pane), 'broker opening', within=15)
    asyncio.run(dispatch())
    assert sent == [] and not pane.results('ask_user')
    assert request(helper, 'describe', opening(pane))['state'] == 'open'
    pane.tmux('send-keys', '-t', f'={NAME}:', 'Escape')
    pane.wait(lambda: pane.results('ask_user'), 'terminal cancellation')
    asyncio.run(dispatch())
    assert sent == ['Enter']


def test_local_edit_claims_dialog(managed_pane):
    pane, helper = managed_pane
    pane.arm(('ask_user', {'question': 'Which fixture?', 'options': [{'title': 'Alpha'}, {'title': 'Beta'}]}))
    pane.say('Ask the fixture question')
    pane.wait(lambda: opening(pane), 'broker opening', within=12)
    bound = opening(pane)
    pane.tmux('send-keys', '-t', f'={NAME}:', 'Down')
    pane.wait(lambda: request(helper, 'describe', bound)['state'] == 'local', 'terminal takes ownership')
    response = request(helper, 'submit', bound, attempt='7'*32, display='8'*64, answers=[{'choices': ['1']}])
    assert response['state'] == 'local' and pane.results('ask_user') == []
    pane.tmux('send-keys', '-t', f'={NAME}:', 'Enter')
    pane.wait(lambda: pane.results('ask_user'), 'local answer')
    assert pane.results('ask_user') == ['User answered: Beta']
    assert not any('inbox' in e.get('message', {}).get('details', {}) for e in bridge.ancestry(tail(pane)))


def opening(pane):
    return next((e['data'] for e in bridge.ancestry(tail(pane)) if e.get('customType') == bridge.OPEN), None)


@pytest.mark.parametrize(('params', 'answers'), [
    ({'question': 'Choose fixture', 'options': [{'title': 'Left'}, {'title': 'Right'}]}, [{'choices': ['2']}]),
    ({'question': 'Name fixture', 'displayMode': 'overlay'}, [{'text': 'First line\nSecond line'}]),
    ({'question': 'Include extra?', 'options': [{'title': 'Yes'}, {'title': 'No'}],
      'allowMultiple': True, 'allowComment': True, 'displayMode': 'overlay'},
     [{'choices': ['1'], 'text': 'also this', 'comment': 'fixture note'}]),
    ({'question': 'Index', 'options': [{'title': str(i)} for i in range(99)]}, [{'choices': ['99']}]),
    ({'questions': [{'question': 'Pick one', 'options': [{'title': 'A'}]}, {'question': 'Notes?'}]},
     [{'skip': True}, {'text': 'Sample'}]),
    ({'questions': [{'question': 'Colors', 'options': [{'title': 'Red'}, {'title': 'Blue'}], 'allowMultiple': True},
                    {'question': 'Name fixture'}], 'allowComment': True},
     [{'choices': ['1', '2'], 'comment': 'both'}, {'text': 'Fixture'}]),
])
def test_original_tool_settles_without_keys(managed_pane, params, answers):
    pane, helper = managed_pane
    pane.arm(('ask_user', params))
    pane.say('Ask the fixture question')
    pane.wait(lambda: opening(pane), 'broker opening', within=12)
    bound = opening(pane)
    spec = request(helper, 'describe', bound)['spec']
    bridge.check_spec(bound, spec)
    attempt, display = '3'*32, '4'*64
    accepted = request(helper, 'submit', bound, attempt=attempt, display=display, answers=answers)
    assert accepted == dict(state='accepted', attempt=attempt)
    pane.wait(lambda: pane.results('ask_user'), 'Pi result')
    receipt = dict(binding=bound, attempt=attempt, display=display, response=bridge.digest(answers))
    expected = bridge.ask_result(spec, answers, receipt)
    assert pane.results('ask_user') == [expected['content'][0]['text']]
    assert bridge.witness(tail(pane), bound, bridge.digest(expected))
    pane.wait(lambda: any('Noted.' in s for s in pane.screen()), 'next model response')


@pytest.mark.parametrize('case', ['ok', 'lost-ack', 'late-record', 'undo', 'lost-race'])
def test_signed_hold_to_pi_and_back(tmp_path, managed_pane, case, monkeypatch):
    import uuid
    from agent_inbox.clock import ts
    from agent_inbox.readers.run import run_json
    from agent_inbox.store import open_items, get_item
    from tests.test_form_whole_live import Whole, HOLD_MS
    from tests.test_form_submit import post, receipt

    pane, helper = managed_pane
    gateway = Whole(tmp_path/'gateway', pane, pane.env['TMUX_TMPDIR'])
    ctx = gateway.ctx
    ctx.question_hosts = frozenset({'hera'})
    calls = []

    async def run(argv, **kwargs):
        assert argv == ['pi-question-client']
        op = json.loads(kwargs['stdin'])['op']
        calls.append(op)
        reply = await run_json([helper], **kwargs)
        if case == 'lost-ack' and op == 'submit':
            from agent_inbox.readers.run import RunResult
            return RunResult(None, None, 0, '', True)
        return reply

    ctx.run = run
    pane.arm(('ask_user', {'question': 'Pick one fixture', 'options': [{'title': 'Alpha'}, {'title': 'Beta'}]}))
    pane.say('Ask the fixture question')
    pane.wait(lambda: opening(pane), 'broker opening', within=12)
    gateway.rounds()
    assert not gateway.seen
    item, = open_items(ctx.db)
    assert item['direct']['spec']['questions'][0]['question'] == 'Pick one fixture'
    body = dict(answer_id=str(uuid.uuid4()), given_at=ts(ctx.clock.now()), hold_ms=HOLD_MS,
                outbox=False, path='screen', display_digest=item['display_digest'], choice=None, condition=None,
                form=dict(v=1, opening=item['direct']['opening'], answers=[{'choices': ['2']}]))
    status, response = post(ctx, item['id'], body)
    assert status == 202 and response['receipt']['state'] == 'held', response
    assert pane.results('ask_user') == [] and 'submit' not in calls
    if case == 'undo':
        ctx.holds.cancel(response['hold_id'], ctx.device, ctx.clock.now())
        asyncio.run(ctx.holds.tick(ctx.clock.now() + 15))
        assert 'submit' not in calls and not pane.results('ask_user')
        return
    if case == 'lost-race':
        pane.tmux('send-keys', '-t', f'={NAME}:', 'Enter')
        pane.wait(lambda: pane.results('ask_user'), 'terminal answer')
    if case == 'late-record':
        from agent_inbox.executors import direct, native
        monkeypatch.setattr(native, 'CONFIRM_READS_MOST', 0)
    assert gateway.due() == []
    if case == 'lost-race':
        assert receipt(ctx)['state'] == 'refused' and 'submit' not in calls
        return
    if case == 'late-record':
        assert receipt(ctx)['state'] == 'uncertain'
        pane.wait(lambda: pane.results('ask_user'), 'recorded result')
        asyncio.run(direct.reconcile(ctx))
    assert receipt(ctx)['state'] == 'recorded', (receipt(ctx), calls)
    assert pane.results('ask_user') == ['User answered: Beta']
    assert get_item(ctx.db, item['id'])['state'] == 'answered'
    assert post(ctx, item['id'], body)[1]['replayed']
    assert calls.count('submit') == 1


@pytest.mark.parametrize(('managed_pane', 'name', 'picks', 'outcome'), [
    ('goal', 'goal_questionnaire', [{'choices': ['1']}, {'text': 'Line one\nLine two'}], 'answered'),
    ('goal', 'propose_goal_draft', [{'choices': ['2']}, {'choices': ['1']}], 'continue'),
    ('goal', 'propose_goal_draft', [{'choices': ['3']}, {'choices': ['2']}], 'cancel'),
    ('goal', 'propose_goal_draft', [{'choices': ['1']}, {'choices': ['1']}], 'created'),
    ('goal', 'set_goal_tasks', [{'choices': ['2']}], 'kept'),
    ('goal', 'set_goal_tasks', [{'choices': ['1']}], 'replaced'),
    ('warden', 'bash', [{'choices': ['1']}], 'allowed'),
    ('warden', 'bash', [{'choices': ['2']}], 'denied'),
    ('warden', 'bash', [{'choices': ['1']}], 'failed'),
], indirect=['managed_pane'])
def test_owner_round_trip(managed_pane, tmp_path, name, picks, outcome):
    import uuid
    from agent_inbox.clock import ts
    from agent_inbox.readers.run import run_json
    from agent_inbox.store import open_items
    from tests.test_form_whole_live import Whole, HOLD_MS
    from tests.test_form_submit import post, receipt

    pane, helper = managed_pane
    gateway = Whole(tmp_path/'gateway', pane, pane.env['TMUX_TMPDIR'])
    ctx = gateway.ctx
    ctx.question_hosts = ctx.warden_question_hosts = frozenset({'hera'})
    calls = []

    async def run(argv, **kwargs):
        assert argv == ['pi-question-client']
        calls.append(json.loads(kwargs['stdin'])['op'])
        return await run_json([helper], **kwargs)

    ctx.run = run
    task = dict(tasks=[dict(id='fixture', title='Tidy notes')], block_completion=True)
    prompt = '/goal Tidy the fixture notes'
    if name == 'bash':
        command = 'printf x >> question_fixture' + ('; false' if outcome == 'failed' else '')
        pane.arm((name, {'command': command}))
        prompt = 'Count the fixture'
    elif name == 'set_goal_tasks':
        pane.arm((name, task))
        prompt = '/goal-direct Tidy the fixture notes'
    elif name == 'propose_goal_draft':
        pane.arm((name, dict(objective='Tidy the fixture notes', auto_continue=False, **task)))
    else:
        pane.arm((name, dict(questions=[dict(question='Which?', options=['Alpha', 'Beta'], recommended=0),
                                       dict(question='Notes?')])))
    pane.say(prompt)
    pane.wait(lambda: opening(pane), 'broker opening', within=15)
    bound = opening(pane)
    gateway.rounds()
    assert not gateway.seen
    item, = open_items(ctx.db)
    assert item.get('direct'), (item['ask'], item['marks'], calls)
    if name == 'bash':
        assert item['risk']['level'] == 'protected' and command in item['direct']['spec']['review']
    if name in ('set_goal_tasks', 'propose_goal_draft'):
        assert item['risk']['level'] in ('risky', 'protected')
    body = dict(answer_id=str(uuid.uuid4()), given_at=ts(ctx.clock.now()), hold_ms=HOLD_MS,
                outbox=False, path='screen', display_digest=item['display_digest'], choice=None, condition=None,
                form=dict(v=1, opening=item['direct']['opening'], answers=picks))
    status, response = post(ctx, item['id'], body)
    assert status == 202 and response['receipt']['state'] == 'held', response
    assert gateway.due() == []
    pane.wait(lambda: pane.results(name), 'tool result', within=12)
    entries = bridge.ancestry(tail(pane))
    message = next(e['message'] for e in entries if e.get('message', {}).get('role') == 'toolResult')
    if name == 'bash':
        proof = next(e['data'] for e in entries if e.get('customType') == 'agent-inbox.decision.v1')
        counted = pane.base/'proj/question_fixture'
        assert (counted.read_text() if counted.exists() else '') == ('' if outcome == 'denied' else 'x')
        assert message['isError'] is (outcome != 'allowed')
    else:
        proof = message['details']['inbox']
    assert proof['outcome'] == ('allowed' if outcome == 'failed' else outcome)
    assert proof['receipt']['binding'] == bound
    assert receipt(ctx)['state'] == 'recorded', (calls, proof, message)
    assert post(ctx, item['id'], body)[1]['replayed'] and calls.count('submit') == 1


def test_ssh_to_disposable_pi():
    from agent_inbox.readers import pinative
    from agent_inbox.readers.run import run_json

    host = os.environ.get('AGENT_INBOX_QUESTION_SSH')
    if not host:
        pytest.skip('requires AGENT_INBOX_QUESTION_SSH=clio or titan')
    assert host in ('clio', 'titan')
    folder = Path(parts()[2]).parent
    fixtures = Path(__file__).parent/'fixtures'
    files = {name: (folder/name).read_text() for name in ('index.ts', 'settings.ts', 'tern.ts', 'package.json',
             'single-select-layout.ts', 'broker.ts', 'question.ts', 'question_client.py')}
    files['goal_state_faux.ts'] = (fixtures/'goal_state_faux.ts').read_text()
    files['livebuilds.py'] = (fixtures.parent/'livebuilds.py').read_text()
    config = dict(host=host, files=files, deck=SID,
                  params={'question': 'Pick a fixture', 'options': [{'title': 'Alpha'}, {'title': 'Beta'}]})
    argv = [pinative.SSH, *pinative.SSH_OPTIONS, host, 'python3', '-I', '-c',
            shlex.quote((fixtures/'question_ssh.py').read_text())]
    with subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as remote:
        remote.stdin.write(json.dumps(config))
        remote.stdin.close()
        directory, entries = json.loads(remote.stdout.readline())
        assert re.fullmatch('/tmp/aq-[a-z0-9_]+', directory)
        bound = bridge.active([json.dumps(e) for e in entries], SID, host)
        assert bound

        async def run(argv, **kwargs):
            # Only the location of the disposable helper differs from an installed host.
            assert argv[-2:] == [host, 'pi-question-client']
            return await run_json([*argv[:-1], directory+'/pi-question-client'], **kwargs)

        description = asyncio.run(bridge.exchange(run, host, bound, 'describe'))
        assert description['binding'] == bound
        spec = description['spec']
        bridge.check_spec(bound, spec)
        attempt, display, answers = 'a'*32, 'b'*64, [{'choices': ['1']}]
        reply = asyncio.run(bridge.exchange(run, host, bound, 'submit', attempt=attempt, display=display,
                                            answers=answers))
        assert reply == {'state': 'accepted', 'attempt': attempt}
        lines = [json.dumps(e) for e in json.loads(remote.stdout.readline())]
        receipt = dict(binding=bound, attempt=attempt, display=display, response=bridge.digest(answers))
        expected = bridge.ask_result(spec, answers, receipt)
        assert bridge.witness(lines, bound, bridge.digest(expected))
        assert remote.wait(timeout=10) == 0
