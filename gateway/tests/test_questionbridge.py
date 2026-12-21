import json
import sqlite3

import pytest

from agent_inbox import questionbridge as bridge
from agent_inbox.canonical import canonical_json
from agent_inbox.readers.pinative import result_of

SPEC = {'owner': 'ask_user', 'questions': [{'question': 'Pick ☃', 'options': [{'title': 'Red'}, {'title': 'Green'}],
        'allowMultiple': True, 'allowFreeform': True, 'allowComment': True, 'allowSkip': False}]}
ANSWERS = [{'choices': ['1', '2'], 'comment': 'café'}]
BOUND = dict(v=1, host='fixture', deck='ab-1', session='session', entry='assistant', epoch='0'*32,
             owner='ask_user', call='tool-1', opening='1'*32, revision=1, digest=bridge.digest(SPEC))


def test_a_listing_keeps_a_session_whatever_its_title():
    """J249 (CC-223): no title keeps a session out of a listing. Until now a title holding "huquq" did, and a listing
    of such sessions alone was an empty listing, so that it was not read as one that failed."""
    from agent_inbox.readers.catalog import _listing
    row = dict(id='ab-123', title='public', tool='pi')
    assert row['id'] in _listing([row], 'hera', None)
    for title in ('huquq-private', 'huququllah', 'Huquq', 'private Huquq'):
        assert _listing([{**row, 'title': title}], 'hera', None)[row['id']].title == title
    assert _listing([{}], 'hera', None) is None


NO_TITLE = object()  # a catalog row that gives no title at all


def pi_titled(title):
    """`tests.test_piasks.PI` under `title`; under NO_TITLE, as the catalog reads a row that gives none: None."""
    import dataclasses
    from agent_inbox.readers.catalog import parse_session
    from tests.test_piasks import PI
    if title is not NO_TITLE:
        return dataclasses.replace(PI, title=title)
    row = {'id': PI.id, 'tool': PI.tool, 'status': PI.status, 'group': PI.group, 'tmux_session': PI.tmux_session}
    session = parse_session(row, PI.host, None)
    assert session.title is None
    return session


# Every title, and every want of one (J249; CC-223, CC-223b).
TITLES = pytest.mark.parametrize('title', ['huquq-private', 'huququllah', 'Huquq', 'pi-work', '', None, NO_TITLE],
                                 ids=['huquq-private', 'huququllah', 'Huquq', 'pi-work', 'empty', 'None', 'missing'])


@TITLES
def test_the_bridge_takes_a_question_whatever_its_sessions_title(tmp_path, title):
    """J249 (CC-223, CC-223b): no title makes a question terminal-only, and neither does the want of one. A question
    of huquq-private, huququllah or Huquq, or of a session with no title ("", None, or a row that gives none), is a
    bridge question as one of pi-work is: the bridge asks its owner to describe it and keeps its route."""
    import asyncio
    from agent_inbox.readers.pinative import Asked, Reading
    from agent_inbox.readers.run import RunResult
    from tests.helpers import make_ctx
    from tests.test_piasks import PI

    bound = {**BOUND, 'host': PI.host, 'deck': PI.id}
    ops = []

    async def run(argv, **kwargs):
        assert argv == ['pi-question-client']
        ops.append(json.loads(kwargs['stdin'])['op'])
        reply = {'state': 'open', 'binding': bound, 'spec': SPEC}
        return RunResult(0, reply, 1, bridge.digest(reply), False)

    ctx = make_ctx(tmp_path)
    ctx.question_hosts, ctx.run = frozenset({PI.host}), run
    question, = SPEC['questions']
    asked = Asked(bound['call'], None, question['question'], None,
                  tuple((option['title'], None) for option in question['options']), multiple=True)
    reading = Reading('pending', asked, opening=bound, assistant_id=bound['entry'])
    seen = asyncio.run(bridge.observe(ctx, pi_titled(title), reading, True, None))
    routes = ctx.db.execute("SELECT key FROM meta WHERE key GLOB 'pi_route:*'").fetchall()
    assert not seen.asked.terminal_only and ops == ['describe'] and len(routes) == 1
    assert seen.asked.direct['opening'] == bridge.digest(bound) and seen.asked.direct['spec'] == SPEC


@TITLES
def test_a_bridge_answer_may_go_to_a_session_whatever_its_title(title):
    """J249 (CC-223, CC-223b): `executors.direct.destination` takes huquq-private, huququllah and Huquq, and a session
    with no title ("", None, or a row that gives none), as it takes pi-work, as Pi sessions of a question host."""
    from types import SimpleNamespace
    from agent_inbox.clock import FakeClock
    from agent_inbox.executors import direct
    from tests.helpers import CTX_NOW
    from tests.test_native_answer import Catalog

    session = pi_titled(title)
    ctx = SimpleNamespace(question_hosts=frozenset({session.host}), catalog=Catalog(session),
                          clock=FakeClock(CTX_NOW))
    assert direct.destination(ctx, session) is None  # hera's own session: no ssh destination


@pytest.mark.parametrize('failure', ['timeout', 'exit', 'queued', 'none'])
def test_live_permit_does_not_clear_an_ambiguous_dispatch(tmp_path, monkeypatch, failure):
    import asyncio
    from types import SimpleNamespace
    from agent_inbox.executors import questionlock
    from agent_inbox.readers.run import RunResult

    # An independent permit connection survives even if the writer disappears.
    ssh = tmp_path/'ssh'
    marker = tmp_path/'ack'
    ssh.write_text('#!/bin/sh\necho ready\ndd bs=1 count=1 of="$ACK" 2>/dev/null\n')
    ssh.chmod(0o700)
    monkeypatch.setenv('ACK', str(marker))
    monkeypatch.setattr(questionlock.pinative, 'SSH', str(ssh))
    ctx = SimpleNamespace(question_hosts={'clio'}, catalog=SimpleNamespace(destination=lambda host: host))
    session = SimpleNamespace(host='clio', tool='pi', id='ab-123')

    async def send(kind):
        data = dict(success=True, tagged=False, delivery='queued_socket' if kind == 'queued' else 'unverified')
        return RunResult(255 if kind == 'exit' else 0, data, 0, '', kind == 'timeout')

    async def exercise():
        async with questionlock.permit(ctx, session) as ready:
            assert ready
            await questionlock.dispatch(send(failure), questionlock.deck_completed)
            # A later confirmed Enter cannot clear an earlier ambiguous write.
            await questionlock.dispatch(send('none'), questionlock.deck_completed)

    asyncio.run(exercise())
    assert marker.read_bytes() == (b'!' if failure == 'none' else b'')


def test_protocol_vectors():
    assert bridge.digest(SPEC) == 'b97bc89a1536f4e1823b49fae5940e14c0f91fafe08456b3e80e971d6200144f'
    assert bridge.digest(ANSWERS) == '75124965ca64a033707afbbbde3f450b87cbab03e1061e0596d9767f007bf098'
    bridge.check_spec(BOUND, bridge.decode(canonical_json(SPEC)))
    for raw in (b'{"x":1,"x":2}', b'{"x":1.5}', b'{"x":"\xff"}', b' '*262145):
        with pytest.raises(ValueError):
            bridge.decode(raw)
    for changed in ({'v': True}, {'revision': False}, {'deck': '../abc'}, {'v': 2}, {'owner': 'unknown'}):
        assert not bridge.binding({**BOUND, **changed})


@pytest.mark.parametrize('bad', [[], [{'skip': True}], [{'text': ' '}], [{'text': 'x'*4001}], [{'choices': []}],
                                 [{'choices': ['1'], 'comment': 'x'*501}], [{'choices': ['3']}], [{'choices': ['2', '1']}],
                                 [{'choices': ['1', '1']}], [{'choices': ['1'], 'other': 1}], [{'text': 'x\x1b[31m'}]])
def test_atomic_validation(bad):
    with pytest.raises(ValueError):
        bridge.resolve(SPEC, bad)


def test_rich_limits_and_masking():
    face = chr(0x1f600)
    for size in (1, 9, 10, 99):
        q = {**SPEC['questions'][0], 'options': [{'title': str(i + 1)} for i in range(size)]}
        spec = {**SPEC, 'questions': [q]}
        bridge.check_spec({**BOUND, 'digest': bridge.digest(spec)}, spec)
        choice = [{'choices': [str(size)], 'text': face*4000, 'comment': face*500}]
        assert bridge.resolve(spec, choice)[0]['response']['kind'] == 'combined'
    for bad in (face*4001, 'hidden\u202econtent', 'foo\r\nbar', 'foo\x00bar', 'password=abcdefghi123456789'):
        with pytest.raises(ValueError):
            bridge.resolve(SPEC, [{'text': bad}])
    for options in ([{'title': str(i)} for i in range(100)], [{'title': 'A'}, {'title': 'A'}]):
        spec = {**SPEC, 'questions': [{**SPEC['questions'][0], 'options': options}]}
        with pytest.raises(ValueError):
            bridge.check_spec({**BOUND, 'digest': bridge.digest(spec)}, spec)


def test_attempt_replay_rollback_and_privacy(tmp_path):
    path = tmp_path/'db'
    db = sqlite3.connect(path)
    db.execute('CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    args = ('writer', 'answer', BOUND, 'b'*64, SPEC, ANSWERS)
    db.execute('BEGIN')
    bridge.reserve_attempt(db, *args)
    db.rollback()
    assert db.execute('SELECT * FROM meta').fetchall() == []
    db.execute('BEGIN')
    first = bridge.reserve_attempt(db, *args)
    db.commit()
    db.close()
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute('BEGIN')
    assert bridge.reserve_attempt(db, *args) == first
    with pytest.raises(ValueError, match='conflict'):
        bridge.reserve_attempt(db, *args[:-1], [{'text': 'other'}])
    db.close()
    assert all(s not in path.read_bytes() for s in ('café'.encode(), b'Green', b'writer', b'Pick'))


def test_one_route_even_with_late_markers(tmp_path):
    db = sqlite3.connect(tmp_path/'routes')
    db.row_factory = sqlite3.Row
    db.execute('CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    db.execute('BEGIN')

    def choose(entry, at, live, enrolled=True):
        return bridge.route(db, deck='ab-1', session='session', entry=entry, call='tool-1', enrolled=enrolled,
                            live=live, read_at=at)
    assert choose('old', 0, None, False) == 'legacy'
    assert choose('old', 1, {**BOUND, 'entry': 'old'}) == 'legacy'
    assert choose('missing', 0, None) == 'reserved'
    assert choose('missing', 0, None) == 'reserved'
    assert choose('missing', 1, None) == 'terminal'
    assert choose('missing', 2, {**BOUND, 'entry': 'missing'}) == 'terminal'
    assert choose('assistant', 0, None) == 'reserved'
    assert choose('assistant', 1, BOUND) == 'direct'
    assert choose('assistant', 2, None) == 'terminal'
    assert choose('assistant', 3, {**BOUND, 'opening': '2'*32}) == 'terminal'
    assert choose('assistant', 4, BOUND) == 'direct'
    db.execute("UPDATE meta SET value='corrupt'")
    assert choose('assistant', 5, BOUND) == 'terminal'
    db.close()


def test_prune_keeps_current_routes_and_attempts_but_forgets_abandoned_metadata(store):
    from agent_inbox.store import prune, put_item, txn
    from tests.test_store import DAY, KEY, T0, d1

    with txn(store):
        for entry, live in [('assistant', BOUND), ('abandoned', None)]:
            bridge.route(store, deck='ab-1', session='session', entry=entry, call='tool-1',
                         enrolled=True, live=live, read_at=T0)
        attempt = bridge.reserve_attempt(store, 'writer', 'answer', BOUND, 'b'*64, SPEC, ANSWERS)
        item = put_item(store, {**d1(), 'id': attempt['item']}, T0, KEY)

    def count():
        return store.execute("SELECT COUNT(*) FROM meta WHERE key GLOB 'pi_*'").fetchone()[0]

    prune(store, T0 + 29 * DAY)
    assert count() == 3 and bridge.owns_route(store, BOUND)
    prune(store, T0 + 31 * DAY)
    assert count() == 2 and bridge.owns_route(store, BOUND)
    put_item(store, {**item, 'stream': None, 'state': 'answered'}, T0 + 31 * DAY, KEY)
    prune(store, T0 + 62 * DAY)
    assert count() == 0 and not bridge.owns_route(store, BOUND)


def test_ancestry_and_legacy_reuse():
    receipt = dict(binding=BOUND, attempt='a'*32, display='b'*64, response=bridge.digest(ANSWERS))
    output = bridge.ask_result(SPEC, ANSWERS, receipt)
    expected = bridge.digest(output)
    assistant = dict(type='message', id='assistant', parentId=None, message=dict(role='assistant', stopReason='toolUse',
                     content=[dict(type='toolCall', id='tool-1', name='ask_user')]))
    marker = dict(type='custom', id='open', parentId='assistant', customType=bridge.OPEN, data=BOUND)
    other = dict(type='custom', id='x', parentId='open', customType='other')
    result = dict(type='message', id='r', parentId='x', message=dict(role='toolResult', toolCallId='tool-1',
                  toolName='ask_user', isError=False, **output))
    lines = [json.dumps(e) for e in (assistant, marker, other, result)]
    assert bridge.witness(lines, BOUND, expected)
    assert not bridge.witness(lines[:-1], BOUND, expected)
    assert not bridge.witness(lines[1:], BOUND, expected)
    assert not bridge.witness(lines, {**BOUND, 'opening': '2'*32}, expected)
    assert not bridge.witness(lines, BOUND, '0'*64)
    for changed in ({'parentId': 'assistant'}, {'parentId': 'r'}, {'message': {**result['message'], 'isError': True}}):
        assert not bridge.witness(lines[:-1]+[json.dumps({**result, **changed})], BOUND, expected)
    assert result_of(lines, 'tool-1')['selections'] == ('Red', 'Green')
    lines.append(json.dumps({**assistant, 'id': 'sibling'}))
    assert not bridge.witness(lines, BOUND, expected)
    assert result_of(lines, 'tool-1') is None
