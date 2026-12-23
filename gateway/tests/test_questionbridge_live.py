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
    elif owner in ('warden', 'warden-deadline'):
        from tests.test_warden_live import parts as warden_parts
        found = warden_parts()
        rule = dict(id='fixture', pattern='question_fixture', severity='confirm', action='dialog')
        warden = dict(enabled=True, typesafe=False, mode='confirm', action=dict(commandRules=[rule]))
    commands = tmp_path/'bin'
    commands.mkdir()
    catalog = json.dumps(dict(id=SID, title='pi-work', group='Personal', tool='pi', tmux_session=NAME))
    program = shlex.join([sys.executable, '-I', str(helper)])
    for name, command in [('agent-deck', f'if [ "$1" = list ]; then echo {shlex.quote("["+catalog+"]")}; '
                                           f'else echo {shlex.quote(catalog)}; fi'),
                          ('pi-question-client', f'if [ "$1" = lock-fd ]; then echo $$ > "${{0%/*}}/lock.pid"; fi\n'
                                                 f'exec {program} "$@"')]:
        script = commands/name
        script.write_text(f'#!/bin/sh\n{command}\n')
        script.chmod(0o700)
    with tempfile.TemporaryDirectory(dir='/tmp', prefix='aq-') as td:
        env = dict(PATH=str(commands)+os.pathsep+os.environ['PATH'], TMUX_TMPDIR=td,
                   PI_QUESTION_HOST='hera', AGENTDECK_INSTANCE_ID=SID, PI_QUESTION_WARDEN='1')
        if owner in ('warden-deadline', 'left-alone'):
            # Advance only the isolated Pi process's monotonic clock, after
            # the modal opens. No change to the installed Warden or broker.
            clock = commands/'clock.cjs'
            clock.write_text("""const now = performance.now.bind(performance);
const expired = () => require('node:fs').existsSync(__dirname + '/advance');
Object.defineProperty(performance, 'now', {value: () => now() + (expired() ? 301000 : 0)});
""")
            env['NODE_OPTIONS'] = f'--require={clock}'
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


@pytest.mark.parametrize('managed_pane', ['warden-deadline'], indirect=True)
def test_remote_deadline_does_not_deny_terminal_allow(managed_pane):
    pane, helper = managed_pane
    counted = pane.base/'proj/question_fixture'
    pane.arm(('bash', {'command': 'printf x >> question_fixture'}))
    pane.say('Count the fixture')
    pane.wait(lambda: opening(pane), 'Warden opening', within=15)
    bound = opening(pane)
    before = request(helper, 'describe', bound)
    assert 0 < before['remaining'] <= 300000
    Path(helper).with_name('advance').touch()
    reply = request(helper, 'submit', bound, attempt='a'*32, display='b'*64, answers=[{'choices': ['1']}])
    assert reply['state'] == 'expired' and not counted.exists()
    # The test's terminal user, not a gateway executor, takes Yes.
    pane.tmux('send-keys', '-t', f'={NAME}:', 'Enter')
    pane.wait(lambda: pane.results('bash'), 'terminal allow', within=12)
    assert counted.read_text() == 'x'
    assert not any(e.get('customType') == 'agent-inbox.decision.v1' for e in bridge.ancestry(tail(pane)))


@pytest.mark.parametrize('managed_pane', ['left-alone'], indirect=True)
def test_a_key_at_the_terminal_holds_a_question_only_while_somebody_is_there(managed_pane):
    """An arrow key in the box makes the question the terminal's alone; left alone, it takes an answer from
    elsewhere again (pi-ask-user's TERMINAL_MS; CC-241)."""
    pane, helper = managed_pane
    pane.arm(('ask_user', {'question': 'Inspect the fixture?', 'options': [{'title': 'Yes'}, {'title': 'No'}]}))
    pane.say('Ask the fixture question')
    pane.wait(lambda: opening(pane), 'broker opening', within=15)
    bound = opening(pane)
    answer = dict(attempt='a'*32, display='b'*64, answers=[{'choices': ['1']}])
    assert request(helper, 'describe', bound)['state'] == 'open'
    pane.tmux('send-keys', '-t', f'={NAME}:', 'Down')
    pane.wait(lambda: request(helper, 'describe', bound)['state'] == 'local', 'the key', within=5)
    assert request(helper, 'submit', bound, **answer)['state'] == 'local' and not pane.results('ask_user')
    Path(helper).with_name('advance').touch()
    assert request(helper, 'describe', bound)['state'] == 'open'
    assert request(helper, 'submit', bound, **answer)['state'] == 'accepted'
    pane.wait(lambda: pane.results('ask_user'), 'the result', within=12)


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
    # Pi has already reaped the one-shot lock helper. An unchanged widget
    # still excludes scanner registration until the owner disposes it.
    pid = int(Path(helper).with_name('lock.pid').read_text())
    assert pid > 0
    with pytest.raises(ProcessLookupError):
        os.kill(pid, 0)

    def inspect():
        return subprocess.run([helper, 'inspect', SID], input=b'', timeout=6, capture_output=True)
    before = inspect()
    assert before.returncode != 0 and before.stdout == b''
    bound = opening(pane)
    assert request(helper, 'describe', bound)['state'] == 'open'
    # Simulate a /tmp cleanup of this fixture only. No lock or unsettled
    # writer marker may depend on this disposable socket namespace.
    import hashlib
    runtime = Path('/tmp') / f'pi-q-{os.getuid()}'
    name = hashlib.sha256(SID.encode()).hexdigest()[:32]
    endpoint = runtime / (name + '.' + bound['opening'])
    assert endpoint.is_socket()
    endpoint.unlink()
    fence = Path(subprocess.check_output([helper, 'fence', SID], text=True).strip())
    assert fence.is_dir() and not fence.is_relative_to(runtime)
    asyncio.run(dispatch())
    assert sent == [] and inspect().returncode != 0 and not pane.results('ask_user')
    pane.tmux('send-keys', '-t', f'={NAME}:', 'Escape')
    pane.wait(lambda: pane.results('ask_user'), 'terminal cancellation')
    pane.wait(lambda: inspect().returncode == 0, 'the lock given up', within=5)  # the owner disposes after the result
    after = inspect()
    assert after.returncode == 0 and after.stdout == b'ready\n'
    asyncio.run(dispatch())
    assert sent == ['Enter']
    # Without a broker lock, no title excludes recapture any longer (J249): the session renamed huquq-private,
    # huququllah or Huquq is to the helper what it is when renamed any other way, pi-renamed.
    deck = Path(helper).with_name('agent-deck')
    listing = deck.read_text()
    looks = []
    for title in ('pi-renamed', 'huquq-private', 'huququllah', 'Huquq'):
        deck.write_text(listing.replace('pi-work', title))
        renamed = inspect()
        looks.append((renamed.returncode, renamed.stdout))
    assert looks == looks[:1] * 4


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


def held_reader(gateway):
    from agent_inbox.readers.piheld import HeldRecords
    from agent_inbox.readers.run import run_text

    async def look(argv, **kwargs):
        assert 'send-keys' not in argv
        return await run_text(argv, **kwargs)

    gateway.ctx.pinative._held = HeldRecords()
    gateway.ctx.run_text = look
    return gateway


@pytest.mark.parametrize('case', ['ok', 'lost-ack', 'late-record', 'undo', 'lost-race', 'restart-held',
                                  'restart-before-call', 'restart-after-call', 'lost-transport', 'stale-client',
                                  'rediscovery', 'two-devices', 'expired', 'record-unavailable', 'rename',
                                  'risk-raised', 'missing-route', 'paused'])
def test_signed_hold_to_pi_and_back(tmp_path, managed_pane, case, monkeypatch):
    import uuid
    from agent_inbox.clock import ts
    from agent_inbox.readers.run import run_json
    from agent_inbox.store import open_items, get_item
    from tests.test_form_whole_live import Whole, HOLD_MS
    from tests.test_form_submit import post, receipt

    pane, helper = managed_pane
    gateway = held_reader(Whole(tmp_path/'gateway', pane, pane.env['TMUX_TMPDIR']))
    ctx = gateway.ctx
    ctx.question_hosts = frozenset({'hera'})
    calls = []
    item = None
    unavailable = case == 'rediscovery'
    if case.startswith('restart-'):
        restarted = held_reader(Whole(tmp_path/'restart', pane, pane.env['TMUX_TMPDIR'])).ctx
        restarted.question_hosts = ctx.question_hosts

    async def run(argv, **kwargs):
        if argv == [ctx.cfg.agent_deck, 'list', '--json']:
            return await run_json([str(Path(helper).with_name('agent-deck')), *argv[1:]], **kwargs)
        assert argv == ['pi-question-client']
        op = json.loads(kwargs['stdin'])['op']
        calls.append(op)
        if unavailable or (case == 'lost-transport' and op == 'submit'):
            from agent_inbox.readers.run import RunResult
            return RunResult(255, None, 0, '', False)
        # Preserve the exact committed state at the cut, without unwinding an exception
        # through the executor (which could otherwise write a spurious outcome).
        if case == 'restart-before-call' and item and op == 'describe' and get_item(ctx.db, item['id'])['state'] == 'sending':
            ctx.db.backup(restarted.db)
        reply = await run_json([helper], **kwargs)
        if case == 'restart-after-call' and op == 'submit':
            ctx.db.backup(restarted.db)
        if case == 'lost-ack' and op == 'submit':
            from agent_inbox.readers.run import RunResult
            return RunResult(None, None, 0, '', True)
        return reply

    ctx.run = run
    params = {'question': 'Pick one fixture', 'options': [{'title': 'Alpha'}, {'title': 'Beta'}]}
    if case == 'expired':
        params['timeout'] = 4000
    pane.arm(('ask_user', params))
    pane.say('Ask the fixture question')
    pane.wait(lambda: opening(pane), 'broker opening', within=12)
    gateway.rounds()
    assert not gateway.seen
    item, = open_items(ctx.db)
    if case == 'rediscovery':
        assert 'direct' not in item and item['marks']['needs_pane']
        unavailable = False
        gateway.rounds()
        recovered, = open_items(ctx.db)
        assert recovered['id'] == item['id'] and recovered['direct'] and not recovered['marks']['needs_pane']
        unavailable = True
        gateway.rounds()
        disabled, = open_items(ctx.db)
        assert disabled['id'] == item['id'] and 'direct' not in disabled and disabled['marks']['needs_pane']
        assert 'submit' not in calls and not gateway.seen
        return
    assert item['direct']['spec']['questions'][0]['question'] == 'Pick one fixture'
    body = dict(answer_id=str(uuid.uuid4()), given_at=ts(ctx.clock.now()), hold_ms=HOLD_MS,
                outbox=False, path='screen', display_digest=item['display_digest'], choice=None, condition=None,
                form=dict(v=1, opening=item['direct']['opening'], answers=[{'choices': ['2']}]))
    if case == 'stale-client':
        # A choice alone is no stale form: since CC-222 it is the one tap on such a question's row
        for bad in ({**body, 'form': {**body['form'], 'opening': '0'*64}}, {**body, 'display_digest': '1'*64}):
            assert post(ctx, item['id'], {**bad, 'answer_id': str(uuid.uuid4())})[0] in (400, 409, 422)
        assert 'submit' not in calls and not gateway.seen and not pane.results('ask_user')
        return
    status, response = post(ctx, item['id'], body)
    assert status == 202 and response['receipt']['state'] == 'held', response
    assert pane.results('ask_user') == [] and 'submit' not in calls
    if case == 'two-devices':
        from agent_inbox.api.app import build_app
        from tests.helpers import client_for, enrol, signed
        other = enrol(ctx, sig=2)

        async def competing():
            async with client_for(build_app(ctx)) as client:
                for answer_id in (body['answer_id'], str(uuid.uuid4())):
                    rival = {**body, 'answer_id': answer_id,
                             'form': {**body['form'], 'answers': [{'choices': ['1']}]}}
                    reply = await signed(client, 'POST', f"/v1/items/{item['id']}/answer", body=canonical_json(rival),
                                         keyid=other + '.sig', scalar=2, created=int(ctx.clock.now()))
                    assert reply.status == 409, await reply.json()
                    await reply.read()
        asyncio.run(competing())
        assert 'submit' not in calls and not pane.results('ask_user')
    if case == 'expired':
        pane.wait(lambda: pane.results('ask_user'), 'terminal timeout', within=8)
    if case == 'rename':
        # No title is private (J249): huquq-private is a new title like any other, and what refuses the answer is
        # the rename itself, the listing's title against the catalog's (`executors.direct.destination`).
        deck = Path(helper).with_name('agent-deck')
        deck.write_text(deck.read_text().replace('pi-work', 'huquq-private'))
        assert request(helper, 'describe', opening(pane))['state'] == 'open'  # the helper asks no title
        async def forbidden(*args, **kwargs):
            pytest.fail('read a renamed record')
        monkeypatch.setattr(ctx.pinative, 'record_now', forbidden)
        assert gateway.due() == []
        assert receipt(ctx)['state'] == 'refused' and 'submit' not in calls and not pane.results('ask_user')
        return
    if case == 'missing-route':
        from agent_inbox.store import txn
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM meta WHERE key GLOB 'pi_route:*'")
    if case == 'paused':
        from agent_inbox import redelivery
        monkeypatch.setattr(ctx.switches, 'target_paused', lambda *_: True)
        assert gateway.due() == []
        assert receipt(ctx)['state'] == 'refused' and not redelivery.read_waits(ctx.db)
        assert 'submit' not in calls and not pane.results('ask_user')
        return
    if case == 'risk-raised':
        from agent_inbox.store import put_item
        held = get_item(ctx.db, item['id'])
        held['risk']['level'] = 'protected'
        changed = put_item(ctx.db, held, ctx.clock.now(), ctx.tag_key)
        assert changed['display_digest'] != body['display_digest']
    if case == 'record-unavailable':
        from agent_inbox.readers import piheld

        async def missing(*args):
            return {}, 'lsof'
        monkeypatch.setattr(piheld, 'look', missing)
    if case == 'restart-held':
        ctx.db.backup(restarted.db)
        restarted.answer_id = ctx.answer_id
        assert restarted.holds.drop_pending_at_start(ctx.clock.now()) == 1
        assert receipt(restarted)['code'] == 'restart'
        assert get_item(restarted.db, item['id'])['state'] == 'open'
        assert 'submit' not in calls
        return
    if case == 'undo':
        ctx.holds.cancel(response['hold_id'], ctx.device, ctx.clock.now())
        asyncio.run(ctx.holds.tick(ctx.clock.now() + 15))
        assert 'submit' not in calls and not pane.results('ask_user')
        return
    if case == 'lost-race':
        pane.tmux('send-keys', '-t', f'={NAME}:', 'Enter')
        pane.wait(lambda: pane.results('ask_user'), 'terminal answer')
    if case in ('late-record', 'lost-transport'):
        from agent_inbox.executors import direct, native
        monkeypatch.setattr(native, 'CONFIRM_READS_MOST', 0)
    assert gateway.due() == []
    if case == 'lost-transport':
        assert receipt(ctx)['state'] == 'uncertain'
        asyncio.run(direct.reconcile(ctx))
        assert post(ctx, item['id'], body)[1]['replayed']
        assert calls.count('submit') == 1 and not pane.results('ask_user')
        return
    if case.startswith('restart-'):
        from agent_inbox import audit, server
        from agent_inbox.executors import direct
        restarted.answer_id, restarted.device = ctx.answer_id, ctx.device
        restarted.run = run
        assert get_item(restarted.db, item['id'])['state'] == 'sending'
        server._settle_native_answers(restarted, ctx.clock.now())
        if case == 'restart-before-call':
            assert receipt(restarted)['state'] == 'refused'
            assert get_item(restarted.db, item['id'])['state'] == 'open'
            return
        assert receipt(restarted)['state'] == 'uncertain'
        asyncio.run(direct.reconcile(restarted))
        assert receipt(restarted)['state'] == 'recorded'
        assert audit.verify_chain(restarted.db)[0]
        assert calls.count('submit') == 1
        prior = os.environ.get('AGENT_INBOX_ROLLBACK_LIB')
        if prior:
            # Open this populated store with the previous gateway, never production state.
            restarted.db.close()
            subprocess.run([sys.executable, '-I', '-c', '''
import sys
sys.path.insert(0, sys.argv[1])
from agent_inbox import audit, store
from agent_inbox.receipts import kept_receipt
db = store.open_store(sys.argv[2])
assert store.get_item(db, sys.argv[3])['state'] == 'answered'
assert kept_receipt(db, *sys.argv[4:6])['state'] == 'recorded'
assert audit.verify_chain(db)[0]
assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
db.close()
''', prior, str(restarted.cfg.store_path), item['id'], ctx.device, ctx.answer_id], check=True)
        return
    if case in ('lost-race', 'expired', 'record-unavailable', 'risk-raised', 'missing-route'):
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


@pytest.mark.parametrize(('managed_pane', 'name', 'key', 'outcome'), [
    ('ask_user', 'ask_user', '2', 'User answered: Beta'),
    ('warden', 'bash', '1', 'allowed'),
    ('warden', 'bash', '2', 'denied'),
], indirect=['managed_pane'])
def test_one_tap_to_pi_and_back(managed_pane, tmp_path, name, key, outcome):
    """CC-222 (John's J245): a question that one tap answers carries its options, and a tap on one, the answer of
    one option that any item takes, is delivered through the real broker as the editor's whole answer of that one
    choice; pi-warden's protected question at a hold under three seconds too."""
    import uuid
    from agent_inbox.clock import ts
    from agent_inbox.readers.run import run_json
    from agent_inbox.store import get_item, open_items
    from tests.test_form_whole_live import Whole
    from tests.test_form_submit import post, receipt

    pane, helper = managed_pane
    gateway = held_reader(Whole(tmp_path/'gateway', pane, pane.env['TMUX_TMPDIR']))
    ctx = gateway.ctx
    ctx.question_hosts = ctx.warden_question_hosts = frozenset({'hera'})
    submitted = []

    async def run(argv, **kwargs):
        if argv == [ctx.cfg.agent_deck, 'list', '--json']:
            return await run_json([str(Path(helper).with_name('agent-deck')), *argv[1:]], **kwargs)
        assert argv == ['pi-question-client']
        message = json.loads(kwargs['stdin'])
        if message['op'] == 'submit':
            submitted.append(message['answers'])
        return await run_json([helper], **kwargs)

    ctx.run = run
    if name == 'bash':
        pane.arm((name, {'command': 'printf x >> question_fixture'}))
        pane.say('Count the fixture')
    else:
        pane.arm((name, {'question': 'Pick one fixture', 'options': [{'title': 'Alpha'}, {'title': 'Beta'}],
                         'allowFreeform': False}))
        pane.say('Ask the fixture question')
    pane.wait(lambda: opening(pane), 'broker opening', within=15)
    gateway.rounds()
    assert not gateway.seen
    item, = open_items(ctx.db)
    labels = ['Allow once', 'Deny'] if name == 'bash' else ['Alpha', 'Beta']
    assert item.get('direct') and [one['label'] for one in item['options']] == labels, item['options']
    body = dict(answer_id=str(uuid.uuid4()), given_at=ts(ctx.clock.now()), hold_ms=1000, outbox=False,
                path='screen', display_digest=item['display_digest'], choice=key, condition=None)
    status, response = post(ctx, item['id'], body)
    assert status == 202 and response['receipt']['state'] == 'held', response
    assert gateway.due() == [] and not gateway.seen                # nothing typed: the bridge alone carries it
    assert receipt(ctx)['state'] == 'recorded', (receipt(ctx), submitted)
    assert submitted == [[{'choices': [key]}]]
    assert get_item(ctx.db, item['id'])['state'] == 'answered'
    if name == 'bash':
        pane.wait(lambda: any(e.get('customType') == 'agent-inbox.decision.v1' for e in bridge.ancestry(tail(pane))),
                  'decision')
        proof = next(e['data'] for e in bridge.ancestry(tail(pane)) if e.get('customType') == 'agent-inbox.decision.v1')
        assert proof['outcome'] == outcome
        if outcome == 'allowed':
            pane.wait(lambda: (pane.base/'proj/question_fixture').exists(), 'the allowed call ran', within=12)
        else:
            assert not (pane.base/'proj/question_fixture').exists()
    else:
        pane.wait(lambda: pane.results(name), 'tool result', within=12)
        assert pane.results(name) == [outcome]


@pytest.mark.parametrize(('managed_pane', 'name', 'picks', 'outcome'), [
    ('goal', 'goal_questionnaire', [{'choices': ['1']}, {'text': 'Line one\nLine two'}], 'answered'),
    ('goal', 'propose_goal_draft', [{'choices': ['2']}, {'choices': ['1']}], 'continue'),
    # The auditor's question is the gateway's own answer, Enabled (J254): no other choice of it is one of the item's
    ('goal', 'propose_goal_draft', [{'choices': ['3']}, {'choices': ['1']}], 'cancel'),
    ('goal', 'propose_goal_draft', [{'choices': ['1']}, {'choices': ['1']}], 'created'),
    ('goal', 'set_goal_tasks', [{'choices': ['2']}], 'kept'),
    ('goal', 'set_goal_tasks', [{'choices': ['1']}], 'replaced'),
    ('warden', 'bash', [{'choices': ['1']}], 'allowed'),
    ('warden', 'bash', [{'choices': ['2']}], 'denied'),
    ('warden', 'bash', [{'choices': ['1']}], 'failed'),
    ('warden', 'bash', [{'choices': ['1']}], 'disabled'),
    ('warden', 'bash', [{'choices': ['1']}], 'revoked'),
], indirect=['managed_pane'])
def test_owner_round_trip(managed_pane, tmp_path, name, picks, outcome):
    import uuid
    from agent_inbox.clock import ts
    from agent_inbox.readers.run import run_json
    from agent_inbox.store import open_items
    from tests.test_form_whole_live import Whole, HOLD_MS
    from tests.test_form_submit import post, receipt

    pane, helper = managed_pane
    gateway = held_reader(Whole(tmp_path/'gateway', pane, pane.env['TMUX_TMPDIR']))
    ctx = gateway.ctx
    ctx.question_hosts = ctx.warden_question_hosts = frozenset({'hera'})
    calls = []

    async def run(argv, **kwargs):
        if argv == [ctx.cfg.agent_deck, 'list', '--json']:
            return await run_json([str(Path(helper).with_name('agent-deck')), *argv[1:]], **kwargs)
        assert argv == ['pi-question-client']
        calls.append(json.loads(kwargs['stdin'])['op'])
        reply = await run_json([helper], **kwargs)
        if armed and calls[-1] == 'describe':
            if outcome == 'disabled':
                from agent_inbox.limits import make_kill_switch
                assert make_kill_switch(ctx.cfg)
            if outcome == 'revoked':
                ctx.db.execute("UPDATE devices SET state='revoked' WHERE device_id=?", (ctx.device,))
        return reply

    ctx.run = run
    armed = False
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
    armed = True
    assert gateway.due() == []
    if outcome in ('disabled', 'revoked'):
        assert receipt(ctx)['state'] == 'refused'
        assert 'submit' not in calls and not (pane.base/'proj/question_fixture').exists()
        return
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


@pytest.mark.parametrize('fault', ['none', 'listing', 'record', 'describe', 'expired', 'in-flight-expiry', 'cold'])
def test_ssh_to_disposable_pi(tmp_path, fault):
    from agent_inbox import redelivery
    from agent_inbox.readers.run import RunResult
    import dataclasses
    import uuid
    from agent_inbox.clock import ts
    from agent_inbox.engine import Engine
    from agent_inbox.readers import pinative
    from agent_inbox.readers.piheld import HeldRecords
    from agent_inbox.store import open_items
    from tests.fakes import FakeSources
    from tests.helpers import CTX_NOW, enrol, make_ctx, settled
    from tests.test_form_submit import post, receipt
    from tests.test_form_whole_live import HOLD_MS
    from tests.test_native_answer import Catalog
    from tests.test_piasks import PI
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
    expired = fault in ('expired', 'in-flight-expiry')
    prompt = {'question': 'Pick a fixture', 'options': [{'title': 'Alpha'}, {'title': 'Beta'}]}
    params = {'questions': [prompt, {'question': 'Notes?'}], 'allowComment': True} if expired else prompt
    config = dict(host=host, files=files, deck=SID, expires=expired, params=params)
    argv = [pinative.SSH, *pinative.SSH_OPTIONS, host, 'python3', '-I', '-c',
            shlex.quote((fixtures/'question_ssh.py').read_text())]
    with subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as remote:
        remote.stdin.write(json.dumps(config)+'\n')
        remote.stdin.flush()
        directory, entries = json.loads(remote.stdout.readline())
        assert re.fullmatch('/tmp/aq-[a-z0-9_]+', directory)
        bound = bridge.active([json.dumps(e) for e in entries], SID, host)
        assert bound

        class RemoteCatalog(Catalog):
            def hosts(self):
                return {host: super().hosts()['clio']}

            def destination(self, name):
                assert name == host
                return host

        submissions = []
        reads = []
        offline = False
        failed = []

        async def run(argv, **kwargs):
            # Run production commands against the isolated home, server and helper only.
            prefix = [pinative.SSH, *pinative.SSH_OPTIONS, host]
            assert argv[:len(prefix)] == prefix
            listing = argv == [*prefix, 'agent-deck', 'list', '--json']
            if offline and ((listing and fault in ('listing', 'expired', 'in-flight-expiry', 'cold'))
                            or (fault == 'record' and kwargs.get('stdin') == pinative.REMOTE_SCRIPT)
                            or (fault == 'describe' and argv[-1] == 'pi-question-client'
                                and json.loads(kwargs['stdin'])['op'] == 'describe')):
                failed.append(fault)
                return RunResult(255, None, 0, '', False)
            if listing:
                return await run_json([*prefix, directory+'/agent-deck', 'list', '--json'], **kwargs)
            if argv[-1] == 'pi-question-client':
                payload = json.loads(kwargs['stdin'])
                reply = await run_json([*prefix, directory+'/pi-question-client'], **kwargs)
                if fault == 'in-flight-expiry' and failed and payload['op'] == 'describe':
                    ctx.clock.advance(redelivery.WINDOW_S)
                if payload['op'] == 'submit':
                    submissions.append((payload, reply.data))
                return reply
            assert kwargs['stdin'] == pinative.REMOTE_SCRIPT
            assert argv[len(prefix):len(prefix)+3] == ['sh', '-s', '--']
            result = await run_json([*prefix, 'env', 'HOME='+directory, 'TMUX_TMPDIR='+directory,
                                     *argv[len(prefix):]], **kwargs)
            reads.append(result.data[SID].get('look'))
            return result

        ctx = make_ctx(tmp_path/'gateway')
        session = dataclasses.replace(PI, host=host, remote=host, tmux_session='fixture')
        ctx.catalog, ctx.run = RemoteCatalog(session), run
        ctx.question_hosts = frozenset({host})
        ctx.pinative = pinative.PiNative(ctx, roots=(), claude_roots=(), held=HeldRecords())
        ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)
        ctx.device = enrol(ctx)
        asyncio.run(ctx.pinative.refresh_remotes())
        asyncio.run(ctx.engine.tick())
        item, = open_items(ctx.db)
        assert item['direct']['opening'] == bridge.digest(bound)
        spec = item['direct']['spec']
        bridge.check_spec(bound, spec)
        answers = ([{'choices': ['1'], 'comment': 'private-comment'}, {'text': 'private-text'}]
                   if expired else [{'choices': ['1']}])
        display = item['display_digest']
        body = dict(answer_id=str(uuid.uuid4()), given_at=ts(ctx.clock.now()), hold_ms=HOLD_MS,
                    outbox=False, path='screen', display_digest=display, choice=None, condition=None,
                    form=dict(v=1, opening=item['direct']['opening'], answers=answers))
        status, response = post(ctx, item['id'], body)
        assert status == 202 and response['receipt']['state'] == 'held' and not submissions

        async def deliver():
            ctx.clock.advance(HOLD_MS / 1000 + 1)
            await ctx.holds.tick(ctx.clock.now())
            await settled(ctx, ctx.device, ctx.answer_id, timeout_s=30)

        offline = fault != 'none'
        asyncio.run(deliver())
        if offline:
            assert failed == [fault] and not submissions
            assert receipt(ctx)['state'] == 'retrying', receipt(ctx)
            offline = False
            assert post(ctx, item['id'], body)[1]['replayed']
            retry = redelivery.Redelivery(ctx)
            assert asyncio.run(retry.tick()) == []
            ctx.clock.advance(redelivery.WINDOW_S + 1 if fault == 'expired' else redelivery.DELAYS_S[0])
            if fault == 'cold':
                previous = ctx
                ctx = make_ctx(tmp_path/'restart')
                previous.db.backup(ctx.db)
                ctx.device, ctx.answer_id = previous.device, previous.answer_id
                ctx.question_hosts, ctx.run = previous.question_hosts, run
                ctx.clock.advance(previous.clock.now() - ctx.clock.now())
                ctx.pinative = pinative.PiNative(ctx, roots=(), claude_roots=(), held=HeldRecords())
                ctx.catalog = None
                retry = redelivery.Redelivery(ctx)
                assert asyncio.run(retry.tick()) == [] and receipt(ctx)['state'] == 'retrying'
                assert not submissions
                ctx.catalog = RemoteCatalog(session)

            async def wake():
                worker = redelivery.Redelivery(ctx) if expired else retry
                assert await worker.tick() == ([] if fault == 'expired' else [item['id']])
                await worker.settled()

            asyncio.run(wake())
            if expired:
                assert not submissions and receipt(ctx)['state'] == 'refused'
                assert not redelivery.read_waits(ctx.db)
                payload, = ctx.db.execute("SELECT payload FROM answers WHERE answer_id=?", (ctx.answer_id,)).fetchone()
                assert 'private-' not in payload and 'text_sha256' in payload and 'comment_sha256' in payload
                assert not ctx.db.execute("SELECT 1 FROM meta WHERE key GLOB 'pi_attempt:*'").fetchone()
                assert post(ctx, item['id'], body)[1]['replayed']
                remote.stdin.close()
                assert remote.wait(timeout=10) == 0
                return
        assert receipt(ctx)['state'] == 'recorded', (reads, receipt(ctx))
        assert post(ctx, item['id'], body)[1]['replayed']
        (payload, reply), = submissions
        assert payload['binding'] == bound and payload['answers'] == answers
        attempt = payload['attempt']
        assert reply == {'state': 'accepted', 'attempt': attempt}
        lines = [json.dumps(e) for e in json.loads(remote.stdout.readline())]
        proof = dict(binding=bound, attempt=attempt, display=display, response=bridge.digest(answers))
        expected = bridge.ask_result(spec, answers, proof)
        assert bridge.witness(lines, bound, bridge.digest(expected))
        assert len(reads) >= 3 and set(reads) == {'dir'}
        remote.stdin.close()
        assert remote.wait(timeout=10) == 0
