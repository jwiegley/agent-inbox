"""Validate the non-ask owners' actual modal and independent decision evidence."""
from __future__ import annotations

import json

from agent_inbox.canonical import canonical_json, sha256_hex

DECISION = 'agent-inbox.decision.v1'
ACTIONS = {
    'propose_goal_draft': [['Confirm', 'Continue chatting', 'Discard draft'], ['Enabled', 'Disabled']],
    'set_goal_tasks': [['Confirm task list', 'Keep current tasks']],
    'warden': [['Allow once', 'Deny']],
}


def digest(value):
    return sha256_hex(canonical_json(value))


def metadata(spec):
    # A literal, complete JSON document, never Markdown or a clipped summary.
    return json.loads(spec['review'])


def agrees(call, spec):
    if not call:
        return False
    name, params = call
    owner = spec['owner']
    if owner != 'warden' and name != owner:
        return False
    questions = spec['questions']
    if any(q['allowMultiple'] or q['allowComment'] or q['allowSkip'] for q in questions):
        return False
    try:
        if owner == 'goal_questionnaire':
            original = params['questions']
            return len(original) == len(questions) and all(
                q['question'] == source['question'] and q.get('context', '') == (source.get('context') or '')
                and q['allowFreeform'] == source.get('allow_custom', True)
                and [o['title'] for o in q['options']] == [s for s in source.get('options', []) if s.strip()]
                for source, q in zip(original, questions))
        if (any(q['allowFreeform'] for q in questions)
                or [[o['title'] for o in q['options']] for q in questions] != ACTIONS[owner]):
            return False
        data = metadata(spec)
        if owner == 'warden':
            return (data['tool'] == name and canonical_json(data['arguments']) == canonical_json(params)
                    and data['policy']['level'] == 'confirm'
                    and (data['policy']['dialogRule'] is True or data['policy']['mode'] == 'confirm'))
        return canonical_json(data['params']) == canonical_json(params)
    except (ValueError, TypeError, KeyError, IndexError, AttributeError, RecursionError):
        return False


def task_shape(tasks):
    """Canonical structural projection of the flat input, in sibling order."""
    groups = {}
    for task in tasks:
        groups.setdefault((task.get('parent_id') or '').strip(), []).append(task)

    def children(parent):
        return [[t['id'].strip(), t['title'].strip(), (t.get('verification_contract') or '').strip() or None,
                 t.get('lightweight_subtasks') is True, children(t['id'].strip())] for t in groups.pop(parent, [])]

    shape = children('')
    if groups:
        raise ValueError('unreachable task')
    return shape


def expected(spec, answers, resolved, receipt):
    """Persist hashes only. Verify the chosen action, not just possession of a receipt."""
    owner = spec['owner']
    if owner == 'goal_questionnaire':
        lines = []
        for q, answer in zip(spec['questions'], resolved):
            text = '**Q:** ' + q['question']
            if q.get('context'):
                text += '\n' + q['context']
            if q['options']:
                text += '\nOptions: ' + ' / '.join(o['title'] for o in q['options'])
            response = answer['response']
            lines.append(text + '\n**A:** ' + (response.get('text') or response['selections'][0]))
        return {'decision': digest([receipt, 'answered']),
                'content': digest([{'type': 'text', 'text': '\n\n---\n\n'.join(lines)}])}
    index = int(answers[0]['choices'][0]) - 1
    data = metadata(spec)
    if owner == 'warden':
        return {'decision': digest([receipt, ('allowed', 'denied')[index]]),
                'call': digest([data['tool'], data['arguments']])}
    draft = owner == 'propose_goal_draft'
    action = (('updated' if data['mode'] == 'tweak' else 'created', 'continue', 'cancel')
              if draft else ('replaced', 'kept'))[index]
    proof = {'decision': digest([receipt, action]), 'previous': digest(data['previous']),
             'call': digest([owner, data['params']])}
    if index:
        return proof
    params = data['params']
    if draft:
        proposed = data['expected']
        objective = proposed['objective']
        # GoalSummary uses JavaScript's first 200 UTF-16 units and a literal ellipsis.
        raw = objective.encode('utf-16-le')
        summary = raw if len(raw) <= 400 else raw[:400] + '…'.encode('utf-16-le')
        proof.update(summary=sha256_hex(summary), auditor=answers[1]['choices'] == ['1'], objective=digest(objective),
                     contract=digest(proposed['contract']), tasks=proposed['tasks'], gate=proposed['gate'])
    else:
        proof['gate'] = data['gate']
    if 'tasks' in params:
        tasks = digest(task_shape(params['tasks']))
        if draft and tasks != proof['tasks']:
            raise ValueError('different proposed tasks')
        proof['tasks'] = tasks
    if 'block_completion' in params and params.get('tasks') and params['block_completion'] is not proof['gate']:
        raise ValueError('different proposed gate')
    return proof


def matches(proof, expected, message=None):
    if not isinstance(proof, dict) or not isinstance(expected, dict):
        return False
    action = proof.get('outcome')
    if digest([proof.get('receipt'), action]) != expected.get('decision'):
        return False
    if message is None:
        return action in ('allowed', 'denied')
    content = digest(message.get('content'))
    if proof.get('content') != content or expected.get('content', content) != content:
        return False
    previous, current = proof.get('previous'), proof.get('current')
    if action == 'answered':
        return True
    if digest(previous) != expected['previous']:
        return False
    if action in ('kept', 'continue', 'cancel'):
        return current is None
    goal = message['details'].get('goal')
    if (not isinstance(goal, dict) or not isinstance(current, dict) or not current.get('id')
            or goal.get('id') != current['id'] or goal.get('revision', 0) != current.get('revision')
            or ('summary' in expected and (not isinstance(goal.get('objective'), str)
                or sha256_hex(goal['objective'].encode('utf-16-le', 'surrogatepass')) != expected['summary']))
            or not expected.get('tasks') or proof.get('tasks') != expected['tasks']
            or any(k in expected and proof.get(k) != expected[k] for k in ('objective', 'contract'))
            or any(k in expected and proof.get(k) is not expected[k] for k in ('gate', 'auditor'))):
        return False
    if action == 'created':
        return previous is None or current['id'] != previous['id']
    return (action in ('updated', 'replaced') and isinstance(previous, dict)
            and current['id'] == previous['id'] and current['createdAt'] == previous['createdAt']
            and current['revision'] > previous['revision'])
