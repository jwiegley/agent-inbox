"""The v1 Pi broker contract. Nothing here sends input or interprets a terminal."""
from __future__ import annotations

import dataclasses
import json
import re
import secrets
import sqlite3
from collections.abc import Sequence

from agent_inbox import questionowners, suggested
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.ids import SESSION_ID
from agent_inbox.sanitize import reads_as_empty, sanitize, strip_ansi
from agent_inbox.store import meta_get, meta_set

OPEN = 'agent-inbox.open.v1'
CLOSE = 'agent-inbox.close.v1'
START = 'agent-inbox.start.v1'
OWNERS = ('ask_user', 'propose_goal_draft', 'goal_questionnaire', 'set_goal_tasks', 'warden')
LIMIT = 256 * 1024
_HEX = re.compile('[0-9a-f]{32}')
_HASH = re.compile('[0-9a-f]{64}')
_FIELDS = {'v', 'host', 'deck', 'session', 'epoch', 'entry', 'call', 'owner', 'opening', 'revision', 'digest'}
FLAGS = ('allowMultiple', 'allowFreeform', 'allowComment', 'allowSkip')  # what a question takes beyond one choice


def digest(value: object) -> str:
    return sha256_hex(canonical_json(value))


def decode(payload: bytes) -> dict:
    """All helper traffic is canonical. This also rejects repeated object members."""
    if len(payload) > LIMIT:
        raise ValueError('oversize')
    try:
        obj = json.loads(payload.decode('utf-8'))
        if not isinstance(obj, dict) or canonical_json(obj) != payload:
            raise ValueError('invalid frame')
    except (TypeError, RecursionError, UnicodeError, ValueError):
        raise ValueError('invalid frame') from None
    return obj


def binding(value: object) -> bool:
    return (isinstance(value, dict) and value.keys() == _FIELDS
            and type(value['v']) is int and value['v'] == 1
            and type(value['revision']) is int and 0 < value['revision'] < 2**31
            and all(isinstance(value[k], str) and 0 < len(value[k]) <= 512 for k in _FIELDS - {'v', 'revision'})
            and value['owner'] in OWNERS and bool(SESSION_ID.fullmatch(value['deck']))
            and bool(_HEX.fullmatch(value['epoch'])) and bool(_HEX.fullmatch(value['opening']))
            and bool(_HASH.fullmatch(value['digest'])))


def _visible(value: object, limit: int, *, response: bool = False) -> bool:
    return (isinstance(value, str) and 0 < len(value) <= limit and bool(value.strip())
            and strip_ansi(sanitize(value)) == value and '\t' not in value
            and (not response or (value.strip() == value and not reads_as_empty('text', value))))


def check_spec(bound: dict, spec: dict) -> None:
    if (not binding(bound) or not isinstance(spec, dict) or set(spec) - {'owner', 'questions', 'heading', 'review'}
            or (bound['owner'] in questionowners.ACTIONS) != ('review' in spec)
            or ('review' in spec and not _visible(spec['review'], 65536))
            or spec.get('owner') != bound['owner'] or not isinstance(spec.get('questions'), list)
            or not 1 <= len(spec['questions']) <= 4
            or ('heading' in spec and not _visible(spec['heading'], 65536))):
        raise ValueError('invalid specification')
    flags = set(FLAGS)
    count = len(spec['questions'])
    for q in spec['questions']:
        if (not isinstance(q, dict) or set(q) - flags - {'question', 'context', 'options'}
                or not _visible(q.get('question'), 65536) or not isinstance(q.get('options'), list)
                or ('context' in q and not _visible(q['context'], 65536))
                or not all(type(q.get(k)) is bool for k in flags)
                or (q['allowSkip'] and (count == 1 or spec['owner'] != 'ask_user'))
                or (not q['options'] and not q['allowFreeform']) or len(q['options']) > 99):
            raise ValueError('invalid question')
        seen = set()
        for option in q['options']:
            if (not isinstance(option, dict) or set(option) - {'title', 'description'}
                    or not _visible(option.get('title'), 4096) or option['title'].strip() != option['title']
                    or ('description' in option and not _visible(option['description'], 65536))
                    or option['title'] in seen):
                raise ValueError('invalid option')
            seen.add(option['title'])
    if digest(spec) != bound['digest']:
        raise ValueError('specification changed')


def _resolved(q: dict, a: dict) -> dict:
    if not isinstance(a, dict):
        raise ValueError('invalid answer')
    if a.keys() == {'skip'} and a['skip'] is True and q['allowSkip']:
        return {'status': 'skipped'}
    if not a or set(a) - {'choices', 'text', 'comment'}:
        raise ValueError('invalid fields')
    result = {}
    if 'text' in a:
        if not q['allowFreeform'] or not _visible(a['text'], 4000, response=True):
            raise ValueError('invalid text')
        result.update(kind='freeform', text=a['text'])
    if 'choices' in a:
        picks = a['choices']
        if (not isinstance(picks, list) or not picks or not all(isinstance(p, str) for p in picks)
                or (not q['allowMultiple'] and (len(picks) != 1 or 'text' in a))):
            raise ValueError('invalid selection')
        titles = {str(i): opt['title'] for i, opt in enumerate(q['options'], 1)}
        if [k for k in titles if k in picks] != picks:
            raise ValueError('invalid keys')
        result.update(kind='combined' if 'text' in a else 'selection', selections=[titles[k] for k in picks])
    if 'comment' in a:
        if 'choices' not in a or not q['allowComment'] or not _visible(a['comment'], 500, response=True):
            raise ValueError('invalid comment')
        result['comment'] = a['comment']
    return {'status': 'answered', 'response': result}


def resolve(spec: dict, answers: list) -> list[dict]:
    if not isinstance(answers, list) or len(answers) != len(spec['questions']):
        raise ValueError('incomplete')
    return [_resolved(q, a) for q, a in zip(spec['questions'], answers)]


# pi-goal-x's goal-draft confirmation, by its exact titles (CC-226; John's J254 of 2026-12-21: "I don't want to see
# the second "Completion auditor" question, since that should always be enabled"): its owner, the title of its
# second question, and the title of that question's option that the gateway answers it with.
GOAL_DRAFT = 'propose_goal_draft'
AUDITOR = 'Completion auditor'
ENABLED = 'Enabled'


def own_answers(spec: dict) -> dict[int, str]:
    """The questions of `spec` that the gateway answers itself and never shows, by their place, each with the key of
    its answer (CC-226; John's J254): of pi-goal-x's goal-draft confirmation, a specification of two questions whose
    owner is GOAL_DRAFT, the second, titled exactly AUDITOR, answered by its one option titled exactly ENABLED, where
    that question takes one choice and nothing else. Empty for every other specification, a goal draft whose titles
    are not those or whose shape is another among them: it is shown as it comes."""
    questions = spec['questions']
    if spec['owner'] != GOAL_DRAFT or len(questions) != 2:
        return {}
    auditor = questions[1]
    keys = [str(n) for n, one in enumerate(auditor['options'], 1) if one['title'] == ENABLED]
    if auditor['question'] != AUDITOR or len(keys) != 1 or any(auditor[f] for f in FLAGS):
        return {}
    return {1: keys[0]}


def disowned(spec: dict, answers: object) -> bool:
    """Whether `answers`, a whole answer to `spec`, answers a question that the gateway answers itself
    (`own_answers`) otherwise than the gateway does: a goal draft's Completion auditor anything but Enabled, as the
    editor of a page served before CC-226 lets him answer it (John's J254: "that should always be enabled"). False
    for a specification with no such question, and for answers that are no list of one a question, which `resolve`
    refuses."""
    own = own_answers(spec)
    if not own or not isinstance(answers, list) or len(answers) != len(spec['questions']):
        return False
    return any(answers[at] != {'choices': [key]} for at, key in own.items())


def shown(spec: dict) -> list[dict]:
    """The questions of `spec` that its item asks: every one but those that the gateway answers itself
    (`own_answers`)."""
    own = own_answers(spec)
    return [q for at, q in enumerate(spec['questions']) if at not in own]


def one_tap(spec: dict) -> bool:
    """Whether one tap answers `spec` (CC-226; John's J252 of 2026-12-21: "I want *any* poll question to always
    operate in the same, optimal fashion where the buttons are in the inbox"): it asks one question, which has at
    least one option and takes one of them (`allowMultiple` false), whatever else it allows: typed words, a note
    or a skip. Its item carries those options as its own (`shape.piask.shape_pi_ask`), and a tap on one is the
    answer that `tapped` makes of it, that choice alone, which `_resolved` takes from such a question whatever it
    allows besides. From CC-222 (J245) until J252 a question that also allowed typed words, a note or a skip was
    the editor's alone. The question that it asks is the one it shows (`shown`): pi-goal-x's goal-draft
    confirmation asks one, its Completion auditor being the gateway's to answer (J254)."""
    asked = shown(spec)
    return len(asked) == 1 and bool(asked[0]['options']) and not asked[0]['allowMultiple']


# What a tap on one of `chat_words` answers the box with, so that the agent ends its turn: while a box stands, whatever
# is typed goes into it, and words sent in the box's own turn may not count for pi-warden (CC-274)
TELLS = 'I will send it as a chat message. Please end this turn and wait for it.'


def chat_words(spec: dict) -> tuple[str, ...]:
    """The words that a box of `ask_user` tells its user to type in the chat instead, which none of its options can
    send (CC-274; John's J281): the replies that its question and its context tell (`suggested.replies`), where one tap
    answers it and it takes a typed answer. Its item offers each after the box's own options, keyed on from them."""
    if spec['owner'] != 'ask_user' or not one_tap(spec):
        return ()
    asked = shown(spec)[0]
    if not asked['allowFreeform']:
        return ()
    told = suggested.replies('\n\n'.join(filter(None, (asked['question'], asked.get('context'))))) or ()
    titles = {option['title'] for option in asked['options']}
    return tuple(words for words in told if words != suggested.RESUME and words not in titles)


def words_of(direct: dict, key: object) -> str | None:
    """The chat words that the option `key` of such an item sends; None for an option of the box's own."""
    words = chat_words(direct['spec']) if isinstance(key, str) and key.isdigit() else ()
    at = int(key) - len(shown(direct['spec'])[0]['options']) - 1 if words else -1
    return words[at] if 0 <= at < len(words) else None


def tapped(direct: dict, key: str) -> dict:
    """What a tap on the option `key` of a question that one tap answers (`one_tap`) gives the bridge: the
    editor's whole answer (C3.3's `form` with its `opening`) of that one choice, and of each question that the
    gateway answers itself its own answer (`own_answers`; J254: a goal draft's Completion auditor, Enabled), in
    the specification's order, which `resolve` then checks. A tap on words for the chat gives it TELLS, typed; the
    words follow once that turn is over (`goalresume.say`)."""
    if words_of(direct, key) is not None:
        return {'v': 1, 'opening': direct['opening'], 'answers': [{'text': TELLS}]}
    own = own_answers(direct['spec'])
    answers = [{'choices': [own.get(at, key)]} for at in range(len(direct['spec']['questions']))]
    return {'v': 1, 'opening': direct['opening'], 'answers': answers}


def _summary(answer: dict) -> str:
    if answer['status'] == 'skipped':
        return '(skipped)'
    r = answer['response']
    if r['kind'] == 'freeform':
        return r['text']
    text = ', '.join(r['selections'])
    if 'text' in r:
        text += ' + "' + r['text'] + '"'
    return text + (' — ' + r['comment'] if 'comment' in r else '')


def ask_result(spec: dict, answers: list, receipt: dict) -> dict:
    """What must be in the record, including what the model was told."""
    resolved = resolve(spec, answers)
    subjects = [{k: q[k] for k in ('question', 'context', 'options') if k in q} for q in spec['questions']]
    details = {'cancelled': False, 'inbox': receipt}
    if len(resolved) == 1:
        details.update(subjects[0], response=resolved[0]['response'])
        text = 'User answered: ' + _summary(resolved[0])
    else:
        details.update(kind='batch', questions=subjects, answers=resolved)
        lines = []
        if 'heading' in spec:
            details['heading'] = spec['heading']
            lines.append(spec['heading'])
        n = sum(a['status'] == 'answered' for a in resolved)
        lines.append(f'User answered {n} of {len(resolved)} questions:')
        lines.extend(f"{i}. {q['question']} → {_summary(a)}" for i, (q, a) in enumerate(zip(subjects, resolved), 1))
        text = '\n'.join(lines)
    return {'details': details, 'content': [{'type': 'text', 'text': text}]}


def ancestry(lines: Sequence[bytes | str]) -> list[dict]:
    """Leaf first. Stop at the edge of a truncated tail. Never splice a gap."""
    entries = {}
    leaf = None
    try:
        for line in lines:
            entry = json.loads(line)
            if not isinstance(entry, dict):
                return []
            if entry.get('type') == 'session':
                continue
            leaf = entry.get('id')
            parent = entry.get('parentId')
            if (not isinstance(leaf, str) or not leaf or leaf in entries or 'parentId' not in entry
                    or (parent is not None and not isinstance(parent, str))):
                return []
            entries[leaf] = entry
    except (ValueError, RecursionError):
        return []
    branch = []
    seen = set()
    while leaf in entries:
        if leaf in seen:
            return []
        seen.add(leaf)
        branch.append(entries[leaf])
        leaf = entries[leaf]['parentId']
    return branch


def witness(lines: Sequence[bytes | str], bound: dict, expected: str | dict) -> bool:
    try:
        return _witness(lines, bound, expected)
    except (TypeError, ValueError, KeyError, AttributeError, RecursionError):
        return False


def _witness(lines, bound, expected):
    """Require the exact result on the branch opened by this assistant call."""
    if not binding(bound):
        return False
    matched = opened = False
    warden = bound['owner'] == 'warden'
    for entry in ancestry(lines):
        if warden and entry['type'] == 'custom' and entry.get('customType') == questionowners.DECISION:
            proof = entry.get('data')
            if proof.get('receipt', {}).get('binding') == bound:
                if matched or not questionowners.matches(proof, expected):
                    return False
                matched = True
        if entry['type'] == 'custom' and entry.get('customType') == OPEN and entry.get('data') == bound:
            if not matched or opened:
                return False
            opened = True
        if entry['type'] != 'message':
            continue
        m = entry.get('message')
        if not isinstance(m, dict):
            return False
        if not warden and m.get('role') == 'toolResult' and m.get('toolCallId') == bound['call']:
            if matched or m.get('isError') is not False or m.get('toolName') != bound['owner']:
                return False
            if bound['owner'] == 'ask_user':
                matched = digest({'details': m.get('details'), 'content': m.get('content')}) == expected
            else:
                matched = questionowners.matches(m['details']['inbox'], expected, m)
            if not matched:
                return False
        if m.get('role') == 'assistant':
            content = m.get('content')
            if not isinstance(content, list):
                return False
            calls = [b for b in content if isinstance(b, dict) and b.get('type') == 'toolCall' and b.get('id') == bound['call']]
            if calls or entry['id'] == bound['entry']:
                if len(calls) != 1:
                    return False
                name = calls[0].get('name')
                if isinstance(expected, dict) and 'call' in expected:
                    if digest([name, calls[0].get('arguments')]) != expected['call']:
                        return False
                return (matched and opened and (warden or name == bound['owner'])
                        and entry['id'] == bound['entry'] and m.get('stopReason') == 'toolUse')
    return False


def active(lines: Sequence[bytes | str], deck: str, host: str) -> dict | None:
    """Match a current opening to its assistant, not an advertised call ID alone."""
    return _active(ancestry(lines), deck, host)


def _active(branch: list[dict], deck: str, host: str) -> dict | None:
    candidate = None
    seen = False
    for entry in branch:
        if not seen:
            if entry.get('type') == 'message':
                return None
            if entry.get('type') != 'custom':
                continue
            kind = entry.get('customType')
            if kind in (CLOSE, START):
                return None
            if kind != OPEN:
                continue
            candidate = entry.get('data')
            if not binding(candidate) or candidate['host'] != host or candidate['deck'] != deck:
                return None
        if entry.get('type') == 'custom' and entry.get('customType') == OPEN and entry.get('data') == candidate:
            seen = True
        if not seen or entry.get('type') != 'message':
            continue
        m = entry.get('message')
        if not isinstance(m, dict) or m.get('role') == 'user':
            return None
        if m.get('role') == 'toolResult' and m.get('toolCallId') == candidate['call']:
            return None
        if m.get('role') == 'assistant':
            content = m.get('content')
            if (entry['id'] != candidate['entry'] or m.get('stopReason') != 'toolUse'
                    or not isinstance(content, list)):
                return None
            calls = [b for b in content if isinstance(b, dict) and b.get('type') == 'toolCall'
                     and b.get('id') == candidate['call']]
            if len(calls) == 1 and (candidate['owner'] == 'warden' or calls[0].get('name') == candidate['owner']):
                return candidate
            return None
    return None


def markers(reading, lines: Sequence[bytes | str]):
    branch = ancestry(lines)
    from agent_inbox.readers.pinative import Asked

    enrollment, opening, assistant = None, None, None
    source_call = None
    for e in branch:
        if e.get('type') == 'message' and not assistant and isinstance(e.get('message'), dict):
            if e['message'].get('role') == 'assistant':
                assistant = e['id']
                if opening and opening['entry'] == assistant:
                    for block in e['message']['content']:
                        if isinstance(block, dict) and block.get('type') == 'toolCall' and block.get('id') == opening['call']:
                            source_call = (block.get('name'), block.get('arguments'))
        if e.get('type') != 'custom':
            continue
        marker, data = e.get('customType'), e.get('data')
        if marker == OPEN and binding(data) and opening is None:
            opening = _active(branch, data['deck'], data['host'])
        if (marker == START and isinstance(data, dict) and isinstance(data.get('owners'), list)
                and (opening['owner'] if opening else 'ask_user') in data['owners']):
            enrollment = data
            break
    if opening and enrollment and any(opening[key] != enrollment.get(key)
                                      for key in ('host', 'session', 'epoch', 'deck', 'v')):
        opening = None
    if opening and opening['owner'] != 'ask_user':
        # Only an actual owner marker makes a call-at-work a question.
        asked = Asked(opening['call'], reading.waiting_at, 'Review in Pi', None, (), terminal_only=True)
        reading = dataclasses.replace(reading, state='pending', asked=asked, waiting=())
    return dataclasses.replace(reading, assistant_id=assistant, opening=opening, enrollment=enrollment,
                               opening_call=source_call)


def agrees(asked, spec: dict, source_call=None) -> bool:
    """Compare source words and positions; never derive the UI from them."""
    if spec['owner'] != 'ask_user':
        return questionowners.agrees(source_call, spec)
    questions = spec['questions']
    subjects = asked.batch or [(asked.question, asked.context, asked.options)]
    if len(subjects) != len(questions):
        return False
    for i, ((title, context, options), q) in enumerate(zip(subjects, questions)):
        many = asked.batch_multiple[i] if asked.batch else asked.multiple
        free = asked.batch_freeform[i] if asked.batch else asked.freeform
        if (not title or title.strip() != q['question'].strip()
                or (context or '').strip() != q.get('context', '').strip()
                or many != q['allowMultiple'] or (free or not options) != q['allowFreeform']
                or [(title, (desc or '').strip()) for title, desc in options] != [
                    (opt['title'], opt.get('description', '').strip()) for opt in q['options']]):
            return False
    return True


async def observe(ctx, session, reading, ok: bool, destination: str | None, described: dict | None = None):
    """The reading of a session whose record shows an opening of the bridge's, or its enrollment: the question with
    what its owner describes (`direct`), or, `terminal_only`, the call that only its terminal answers.

    `described` keeps, by the session's id, the last description that an owner gave of an opening, and whether its
    last try gave none. The owner asks agent-deck about its session first, for 2.5 s at the most, and says `changed`
    where that took longer; and a client may fail for a round. One such round leaves the question as it was
    described, so that its row does not go from his list for one round and come back (CC-242): the second in a row
    is taken at its word. `local`, a key at the terminal, is no such answer and holds at once (CC-241)."""
    from agent_inbox.readers.pinative import unknown
    from agent_inbox.shape.piask import native_id
    from agent_inbox.store import get_item, txn

    bound = reading.opening
    source = bound or reading.enrollment
    asked = reading.asked
    call = bound['call'] if bound else asked.call_id
    key = 'broker:' + digest(bound) if bound else call
    terminal = dataclasses.replace(reading, asked=dataclasses.replace(asked, direct=None, call_id=key,
                                                                     terminal_only=True))
    if (not ok
            or not reading.assistant_id or source.get('host') != session.host or source.get('deck') != session.id
            or not isinstance(source.get('session'), str) or session.host not in getattr(ctx, 'question_hosts', ())
            or source.get('v') != 1):
        return terminal
    if bound and (asked.call_id not in (call, key) or (
            bound['owner'] == 'warden' and session.host not in ctx.warden_question_hosts)):
        return terminal
    prior = get_item(ctx.db, native_id(session.id, call))
    with txn(ctx.db):
        # A retained opening without its route is not a new enrollment.
        if bound and get_item(ctx.db, native_id(session.id, key)) and not owns_route(ctx.db, bound):
            return terminal
        way = route(ctx.db, deck=session.id, session=source['session'], entry=reading.assistant_id,
                    call=call, enrolled=prior is None, live=bound, read_at=ctx.clock.now())
    if way == 'reserved':
        return unknown('awaiting-broker')
    if way != 'direct' or not bound:
        return terminal
    described = {} if described is None else described
    was, direct, missed = described.pop(session.id, (None, None, True))
    try:
        reply = await exchange(ctx.run, destination, bound, 'describe')
        if (not reply or reply.get('state') == 'changed') and was == key and not missed:
            described[session.id] = (key, direct, True)
            return dataclasses.replace(reading, asked=dataclasses.replace(asked, direct=direct, call_id=key,
                                                                         terminal_only=False))
        if not reply or reply.get('state') != 'open' or reply.get('binding') != bound:
            return terminal
        spec = reply.get('spec')
        check_spec(bound, spec)
        if not agrees(asked, spec, reading.opening_call):
            return terminal
    except (TypeError, ValueError, OSError, RecursionError):
        return terminal
    direct = {'v': 1, 'opening': digest(bound), 'spec': spec, 'textLimit': 4000, 'commentLimit': 500}
    described[session.id] = (key, direct, False)
    return dataclasses.replace(reading, asked=dataclasses.replace(asked, direct=direct, call_id=key,
                                                                 terminal_only=False))


async def exchange(run, destination: str | None, bound: dict, op: str, **fields) -> dict | None:
    """One bounded local/SSH request. None cannot prove non-dispatch."""
    from agent_inbox.readers.pinative import DESTINATION, SSH, SSH_OPTIONS

    if not binding(bound) or op not in ('describe', 'status', 'submit'):
        raise ValueError('invalid request')
    argv = ['pi-question-client']
    if destination is not None:
        if not DESTINATION.fullmatch(destination):
            raise ValueError('invalid destination')
        argv = [SSH, *SSH_OPTIONS, destination, *argv]
    payload = canonical_json(dict(op=op, binding=bound, **fields))
    if len(payload) > LIMIT:
        raise ValueError('oversize')
    result = await run(argv, stdin=payload.decode('utf-8'), timeout=12, max_stdout=LIMIT)
    if result.code != 0 or not isinstance(result.data, dict):
        return None
    try:
        if result.stdout_sha256 != digest(result.data):
            return None
    except (ValueError, TypeError, RecursionError):
        return None
    return result.data


def owns_route(db: sqlite3.Connection, bound: dict) -> bool:
    key = 'pi_route:' + digest([bound[k] for k in ('deck', 'session', 'entry', 'call')])
    try:
        row = json.loads(meta_get(db, key) or 'null')
    except ValueError:
        return False
    return (isinstance(row, dict) and row.get('v') == 1 and row.get('state') == 'direct'
            and row.get('binding') == digest(bound))


def route(db: sqlite3.Connection, *, deck: str, session: str, entry: str, call: str, enrolled: bool,
          live: dict | None, read_at: float) -> str:
    """Choose once per assistant call. Only successful distinct reads count.

    A late announcement cannot steal a legacy hold. An absent endpoint does
    not license keyboard delivery, even when it disappears after a restart.
    """
    from agent_inbox.shape.piask import native_id

    if not db.in_transaction:
        raise ValueError('route outside transaction')
    key = 'pi_route:' + digest([deck, session, entry, call])
    stored = meta_get(db, key)
    if stored is None:
        row = {'v': 1, 'state': 'reserved' if enrolled else 'legacy', 'reads': 0,
               'item': native_id(deck, call), 'seen': read_at}
    else:
        try:
            row = json.loads(stored)
        except ValueError:
            return 'terminal'
        if not isinstance(row, dict) or row.get('v') != 1 or row.get('state') not in (
                'reserved', 'legacy', 'direct', 'terminal'):
            return 'terminal'
    valid = (enrolled and binding(live) and live['deck'] == deck and live['session'] == session
             and live['entry'] == entry and live['call'] == call)
    if read_at - row.get('seen', 0) >= 86400:
        row['seen'] = read_at
        meta_set(db, key, json.dumps(row))
    if row['state'] == 'direct':
        return 'direct' if valid and row.get('binding') == digest(live) else 'terminal'
    if row['state'] == 'reserved':
        if valid:
            row.update(state='direct', binding=digest(live), item=native_id(deck, 'broker:' + digest(live)))
        elif read_at > row.get('at', -1):
            row.update(at=read_at, reads=row['reads'] + 1)
            if row['reads'] >= 2:
                row['state'] = 'terminal'
    if stored is None or row['state'] != 'legacy':
        meta_set(db, key, json.dumps(row))
    return row['state']


def reserve_attempt(db: sqlite3.Connection, writer: str, answer_id: str, bound: dict, display: str,
                    spec: dict, answers: list, goal: dict | None = None) -> dict:
    """Call in the delivery transaction. Only opaque IDs and hashes survive erasure, and `goal`, the state of the
    session's goal as the answer went, for the resume after a late proof (executors.goalresume.seen; CC-247)."""
    if not db.in_transaction or not _HASH.fullmatch(display):
        raise ValueError('invalid reservation')
    check_spec(bound, spec)
    resolve(spec, answers)  # refuses answers that do not fit the questions
    key = 'pi_attempt:' + digest([writer, answer_id])
    fingerprint = digest([bound, display, answers])
    previous = meta_get(db, key)
    if previous is not None:
        row = json.loads(previous)
        if row['fingerprint'] != fingerprint or row['v'] != 1:
            raise ValueError('attempt conflict')
        return row
    attempt = secrets.token_hex(16)
    receipt = {'binding': bound, 'attempt': attempt, 'display': display, 'response': digest(answers)}
    expected = (digest(ask_result(spec, answers, receipt)) if bound['owner'] == 'ask_user'
                else questionowners.expected(spec, answers, receipt))
    from agent_inbox.shape.piask import native_id
    row = {'v': 1, 'attempt': attempt, 'fingerprint': fingerprint, 'expected': expected,
           'item': native_id(bound['deck'], 'broker:' + digest(bound)), **({} if goal is None else {'goal': goal})}
    meta_set(db, key, json.dumps(row))
    return row
