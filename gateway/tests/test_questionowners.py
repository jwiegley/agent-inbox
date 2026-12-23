"""Decision proof cannot come from the tool that Warden guarded, or vice versa."""
import json

import pytest

from agent_inbox import questionbridge as bridge, questionowners as owners
from tests.test_questionbridge import BOUND


def approval():
    params = {'command': 'printf fixture'}
    action = dict(tool='bash', arguments=params, policy=dict(level='confirm', mode='confirm', dialogRule=False))
    question = dict(question='Allow this call?', options=[dict(title=t) for t in owners.ACTIONS['warden'][0]],
                    allowMultiple=False, allowComment=False, allowSkip=False, allowFreeform=False)
    spec = dict(owner='warden', review=json.dumps(action), questions=[question])
    bound = dict(BOUND, owner='warden', digest=bridge.digest(spec))
    answers = [{'choices': ['1']}]
    receipt = dict(binding=bound, response=bridge.digest(answers), display='c'*64, attempt='d'*32)
    proof = dict(receipt=receipt, outcome='allowed')
    expected = owners.expected(spec, answers, receipt)
    call = dict(type='toolCall', name='bash', arguments=params, id=bound['call'])
    entries = [dict(type='message', id='assistant', parentId=None,
                    message=dict(role='assistant', stopReason='toolUse', content=[call])),
               dict(type='custom', customType=bridge.OPEN, data=bound, id='opened', parentId='assistant'),
               dict(type='custom', customType=owners.DECISION, data=proof, id='decision', parentId='opened'),
               dict(type='message', id='done', parentId='decision', message=dict(
                   role='toolResult', toolName='bash', toolCallId=bound['call'], isError=True))]
    return spec, bound, expected, entries


@pytest.mark.parametrize('corruption', ['tool', 'args', 'decision', 'attempt', 'branch', 'opening'])
def test_protected_decision_is_not_tool_success(corruption):
    spec, bound, expected, entries = approval()
    bridge.check_spec(bound, spec)
    witness = lambda: bridge.witness([json.dumps(e) for e in entries], bound, expected)
    assert witness()
    call = entries[0]['message']['content'][0]
    assert owners.agrees(('bash', call['arguments']), spec)
    assert not owners.agrees(('bash', {'command': 'unreviewed'}), spec)
    proof = entries[2]['data']
    if corruption == 'tool':
        call['name'] = 'read'
    elif corruption == 'args':
        call['arguments']['command'] += ' changed'
    elif corruption == 'decision':
        proof['outcome'] = 'denied'
    elif corruption == 'attempt':
        proof['receipt']['attempt'] = 'e'*32
    elif corruption == 'branch':
        entries[-1]['parentId'] = 'opened'
        entries[-1]['message']['isError'] = False
    else:
        entries[1]['data'] = dict(bound, opening='f'*32)
    assert not witness()


def test_summary_split_inside_utf16_pair_does_not_change_full_objective_proof():
    objective = 'a'*199 + '\U0001f313'
    proposed = dict(objective=objective, contract='', tasks=bridge.digest([]), gate=False)
    spec = dict(owner='propose_goal_draft', review=json.dumps(dict(
        params={}, mode='new', previous=None, expected=proposed)))
    expected = owners.expected(spec, [{'choices': ['1']}, {'choices': ['2']}], {})
    goal = dict(id='fixture', revision=1, objective='a'*199+'\ud83c\u2026')
    message = dict(details=dict(goal=goal), content=[])
    proof = dict(outcome='created', receipt={}, previous=None, current=goal, auditor=False,
                 gate=False, tasks=proposed['tasks'], objective=bridge.digest(objective),
                 content=bridge.digest([]), contract=bridge.digest(''))
    assert owners.matches(proof, expected, message)
    assert not owners.matches(dict(proof, objective=bridge.digest('different')), expected, message)
    goal['objective'] = 'a'*199+'\ufffd\u2026'
    assert not owners.matches(proof, expected, message)


def test_replacing_tasks_needs_same_incarnation_new_revision_and_reviewed_gate():
    previous = dict(id='fixture', createdAt='then', revision=9)
    after = dict(previous, revision=10)
    params = dict(block_completion=True, tasks=[dict(id='a', title='First'), dict(id='b', title='Second', parent_id='a')])
    spec = dict(owner='set_goal_tasks', review=json.dumps(dict(previous=previous, params=params, gate=True)))
    expected = owners.expected(spec, [{'choices': ['1']}], {})
    message = dict(details=dict(goal=after), content=[dict(type='text', text='Task list set and confirmed.')])
    proof = dict(receipt={}, outcome='replaced', previous=previous, current=after, gate=True,
                 tasks=bridge.digest([['a', 'First', None, False, [['b', 'Second', None, False, []]]]]),
                 content=bridge.digest(message['content']))
    assert owners.matches(proof, expected, message)
    assert not owners.matches(dict(proof, gate=False), expected, message)
    assert not owners.matches(dict(proof, tasks=bridge.digest([])), expected, message)
    for changed in [previous, dict(after, createdAt='elsewhere'), dict(after, id='other')]:
        assert not owners.matches(dict(proof, current=changed), expected, dict(message, details=dict(goal=changed)))


def test_a_result_whose_text_another_extension_shortened_proves_the_answer_all_the_same():
    # CC-253. pi-warden leaves out of a long result the lines that repeat an earlier one, after its owner signed the
    # text: "[pi-warden: the next 51 lines repeat an earlier goal_questionnaire result]". The receipt and what the owner
    # says of the goal prove the answer; the text beside them never did.
    previous = dict(id='fixture', createdAt='then', revision=9)
    after = dict(previous, revision=10)
    spec = dict(owner='set_goal_tasks', review=json.dumps(dict(
        previous=previous, params=dict(block_completion=True, tasks=[dict(id='a', title='First')]), gate=True)))
    expected = owners.expected(spec, [{'choices': ['1']}], {})
    proof = dict(receipt={}, outcome='replaced', previous=previous, current=after, gate=True,
                 tasks=bridge.digest([['a', 'First', None, False, []]]), content=bridge.digest(['The whole text.']))
    shortened = dict(details=dict(goal=after), content=[dict(type='text', text='[pi-warden: 51 lines omitted]')])
    assert owners.matches(proof, expected, shortened)
    # The questionnaire of pi-goal-x: its receipt holds the digest of the answers themselves
    asked = dict(question='Which?', options=[dict(title='One'), dict(title='Two')], allowMultiple=False,
                 allowComment=False, allowSkip=False, allowFreeform=False)
    spec, answers = dict(owner='goal_questionnaire', questions=[asked]), [{'choices': ['2']}]
    receipt = dict(response=bridge.digest(answers))
    expected = owners.expected(spec, answers, receipt)
    proof = dict(receipt=receipt, outcome='answered', content=bridge.digest(['The whole text.']))
    assert owners.matches(proof, expected, shortened)
    other = dict(proof, receipt=dict(response=bridge.digest([{'choices': ['1']}])))
    assert not owners.matches(other, expected, shortened) and not owners.matches(dict(proof, outcome='x'), expected, shortened)
