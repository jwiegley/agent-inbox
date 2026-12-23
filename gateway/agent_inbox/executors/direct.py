"""A Pi opening has one route. Never fall through to a keyboard executor."""
import asyncio
import json

from agent_inbox import questionbridge as bridge, redelivery
from agent_inbox.clock import ts
from agent_inbox.executors import native, ownsubmit
from agent_inbox.launch import development_env
from agent_inbox.logrule import log_event
from agent_inbox.model import display_digest
from agent_inbox.readers import catalog
from agent_inbox.readers.catalog import REMOTE_PERIOD_S, STALE_AFTER_S
from agent_inbox.receipts import GATEWAY_DEVICE, as_write
from agent_inbox.shape.piask import closed_series, native_id
from agent_inbox.store import get_item, meta_get, txn


class _RemoteUnavailable(ValueError):
    """A read-only probe failed. Never retry a possibly dispatched submission."""


def destination(ctx, session):
    if (not session or session.tool != 'pi'
            or session.host not in ctx.question_hosts or session.archived or native.pinative.halted(session)):
        raise ValueError('ineligible')
    current = ctx.catalog.session(session.id)
    if (not current or current.host != session.host or current.tool != session.tool or current.title != session.title
            or current.tmux_session != session.tmux_session or current.tmux_socket != session.tmux_socket
            or current.archived or native.pinative.halted(current)):
        raise ValueError('changed destination')
    host_state = ctx.catalog.hosts().get(session.host)
    age_limit = STALE_AFTER_S if session.host == native.HERA else 3 * REMOTE_PERIOD_S
    if not host_state or host_state.listed_at is None:
        raise ValueError('unknown host')
    if not host_state.reachable or ctx.clock.now() - host_state.listed_at > age_limit:
        if session.host != native.HERA:
            raise _RemoteUnavailable('stale authorization')
        raise ValueError('stale authorization')
    if session.host == native.HERA:
        return None
    host = ctx.catalog.destination(session.host)
    if not host or not native.pinative.DESTINATION.fullmatch(host):
        raise ValueError('unknown host')
    return host


async def live_record(ctx, session, host):
    """A catalog tick predating a rename must not authorize a fresh record read."""
    if destination(ctx, session) != host:
        raise ValueError('destination changed')
    if host is None:
        result = await ctx.run([ctx.cfg.agent_deck, 'list', '--json'], timeout=catalog.LIST_TIMEOUT_S,
                               env=development_env(ctx.cfg))
    else:
        reader = native.pinative
        result = await ctx.run([reader.SSH, *reader.SSH_OPTIONS, host, 'agent-deck', 'list', '--json'],
                               timeout=reader.REMOTE_TIMEOUT_S)
    if result.code != 0 or result.timed_out:
        if host is not None:
            raise _RemoteUnavailable('no live listing')
        raise ValueError('no live listing')
    rows = catalog._listing(result.data, session.host, session.remote)
    current = rows and rows.get(session.id)
    if not current or current.group != session.group or destination(ctx, current) != host:
        raise ValueError('ineligible session')
    reading, lines = await native.read_now(ctx, session, host, require_held=True)
    if host is not None and reading.cause in ('remote-failed', 'remote-timeout'):
        raise _RemoteUnavailable(reading.cause)
    return reading, lines


async def reconcile(ctx):
    """Settle each answer of the last day that the bridge took and that was left `uncertain`, once the session's record
    has its proof. Read-only at the Pi end, including after a crash between submit and ACK. The answers are found by
    their items, since the gateway's own, Auto-approve's, has no row of `answers` (`receipts.as_write`; CC-237)."""
    if ctx.catalog is None:
        return
    rows = ctx.db.execute(
        """SELECT data FROM items WHERE state='uncertain' AND json_type(data,'$.direct')='object'
           AND json_extract(data,'$.answer.given_at')>=?
           ORDER BY json_extract(data,'$.answer.given_at') DESC LIMIT 32""",
        (ts(ctx.clock.now() - 86400),)).fetchall()
    for row in rows:
        item = json.loads(row['data'])
        answer = item.get('answer')
        if not isinstance(answer, dict) or not answer.get('answer_id'):
            continue
        answer = as_write(answer)
        try:
            writer, answer_id = answer['device_id'], answer['answer_id']
            summary = meta_get(ctx.db, 'pi_attempt:' + bridge.digest([writer, answer_id]))
            if summary is None:
                continue
            attempt = json.loads(summary)
            session = ctx.catalog.session(item['asker']['session_id'])
            host = destination(ctx, session)
            if session.host != item['asker']['host'] or attempt['v'] != 1:
                continue
            async with ctx.locks.lock(session.id):
                _, lines = await live_record(ctx, session, host)
                opening = item['direct']['opening']
                bound = next((e['data'] for e in bridge.ancestry(lines) if e.get('type') == 'custom'
                              and e.get('customType') == bridge.OPEN and bridge.binding(e.get('data'))
                              and bridge.digest(e['data']) == opening), None)
                if not bound or not bridge.witness(lines, bound, attempt['expected']):
                    continue
                current = get_item(ctx.db, item['id'])
                if (not current or current['state'] != 'uncertain'
                        or not native.holds_answer(current, writer, answer_id)):
                    continue
                native._write(ctx, item['id'], answer, native._ANSWERED, ctx.clock.now(), late_proof=True, digits=0,
                              was=(session, attempt.get('goal')))
        except (KeyError, TypeError, ValueError, OSError, RecursionError):
            continue


async def send(ctx, session, item: dict, answer: dict) -> dict:
    """Deliver `answer` to the question `item` through Pi's question bridge, and write its outcome. The answer is
    the editor's whole one (its `form`, with the bridge's `opening`), or a tap on one option of a question that
    one tap answers (`bridge.one_tap`), which goes as the editor's whole answer of that one choice (CC-222;
    `bridge.tapped`). It is bound to the item it was given on (`display_digest`): nothing is sent unless the
    session's live record, the owner's own description and the stored item still agree with it.

    The gateway's own answer, Auto-approve's (`executors.ownsubmit`; CC-222, John's J246), goes by this same path
    as a tap, under the pseudo device `receipts.GATEWAY_DEVICE`. Of it the recheck before the attempt asks the
    write switches alone, no device having given it (`Holds.write_refusal`; the coordinator's ruling of 2026-12-20);
    every other check here stands for it as for a device's answer. And at that last check, with no wait between it
    and the attempt's reservation, it asks Auto-approve's settings once more (`ownsubmit.approving`: Auto-approve
    for a routine or a risky question, both boxes for a protected one): either box turned off while the record and
    the description were awaited leaves it `Not sent`, logged as `direct.switched_off` (CC-222's second round). A
    device's answer is not asked them."""
    item_id = item['id']
    direct = item.get('direct')
    form = answer.get('form')
    if form is None and direct and isinstance(answer.get('choice'), str) and bridge.one_tap(direct['spec']):
        form = bridge.tapped(direct, answer['choice'])  # a tap on one of the item's options (CC-222; J245)
    form = form or {}
    writer, answer_id = answer['device_id'], answer['answer_id']
    called = False

    def settle(outcome):
        # A series closes at its review, as every form does (C8.30; CC-245); one question stays the one it was.
        series = outcome == native._ANSWERED and (item['form'] or {}).get('steps', 0) > 2
        shaped = (lambda: closed_series(get_item(ctx.db, item_id), form['answers'])) if series else None
        return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=0 if called else None,
                             shaped=shaped)

    if (not session or not direct or form.get('opening') != direct['opening'] or form.get('v') != 1
            or answer.get('display_digest') != item['display_digest']):
        return settle(native._GONE)
    async with ctx.locks.lock(session.id):
        try:
            host = destination(ctx, session)
            if session.host != item['asker']['host']:
                return settle(native._GONE)
            reading, lines = await live_record(ctx, session, host)
            bound = bridge.active(lines, session.id, session.host)
            if (reading.state != 'pending' or not bound or reading.asked.call_id != bound['call']
                    or (bound['owner'] == 'warden' and session.host not in ctx.warden_question_hosts)
                    or bridge.digest(bound) != direct['opening']
                    or native_id(session.id, 'broker:' + direct['opening']) != item_id):
                return settle(native._GONE)
            description = await bridge.exchange(ctx.run, host, bound, 'describe')
            if (host is None and description is None) or (description or {}).get('state') == 'changed':
                # The owner asks agent-deck about its session first, and says `changed` where that is slow for a moment
                # (CC-242). Nothing is reserved or sent yet, and a refusal here costs him every answer of a series.
                description = await bridge.exchange(ctx.run, host, bound, 'describe')
            if host is not None and description is None:
                raise _RemoteUnavailable('no description')
            if (not description or description.get('state') != 'open' or description.get('binding') != bound
                    or description.get('spec') != direct['spec'] or not bridge.agrees(
                        reading.asked, direct['spec'], reading.opening_call)):
                return settle(native._GONE)
            if not native._unsettled(ctx.db, item_id, answer):
                return native._kept(ctx.db, writer, answer_id)
            stored = get_item(ctx.db, item_id)
            display = display_digest(stored)
            now = ctx.clock.now()
            if (display != answer['display_digest'] or destination(ctx, session) != host
                    or ctx.switches.target_paused(session.id, now) or ctx.holds.write_refusal(writer, now)
                    or (bound['owner'] == 'warden' and session.host not in ctx.warden_question_hosts)):
                return settle(native._NOT_SENT)
            if writer == GATEWAY_DEVICE and stored['form'] is None and not ownsubmit.approving(ctx.db, stored):
                log_event('direct.switched_off', target=item_id, answer=answer_id)
                return settle(native._NOT_SENT)
            with txn(ctx.db):
                if meta_get(ctx.db, 'pi_attempt:' + bridge.digest([writer, answer_id])) is not None:
                    return settle(native._UNCERTAIN)
                if not bridge.owns_route(ctx.db, bound):
                    return settle(native._NOT_SENT)
                if answer.get('retry'):
                    wait = redelivery.read_waits(ctx.db).get(item_id)
                    if (not wait or (wait['device_id'], wait['answer_id']) != (writer, answer_id)
                            or wait['cause'] != 'no_record'
                            or ctx.clock.now() >= wait['first_at'] + redelivery.WINDOW_S):
                        return settle(native._NOT_SENT)
                row = bridge.reserve_attempt(ctx.db, writer, answer_id, bound, display, direct['spec'], form['answers'],
                                             goal=native.goal_seen())
                if not native._calling(ctx, item_id, answer):
                    raise ValueError('no audit')
            called = True
            attempt = row['attempt']
            reply = await bridge.exchange(ctx.run, host, bound, 'submit', attempt=attempt, display=display,
                                          answers=form['answers'])
            if reply == {'state': 'accepted', 'attempt': attempt}:
                native.progress(ctx, item_id, answer, 'pi_accepted')
            elif reply and reply.get('state') in ('invalid', 'changed', 'expired', 'local', 'conflict'):
                return settle(native._GONE)
            # A lost ACK cannot prove rejection. Never retransmit; read the record instead.
            until = asyncio.get_running_loop().time() + native.CONFIRM_S
            for n in range(native.CONFIRM_READS_MOST):
                if n:
                    if asyncio.get_running_loop().time() >= until:
                        break
                    await asyncio.sleep(native.CONFIRM_EVERY_S)
                _, lines = await live_record(ctx, session, host)
                if bridge.witness(lines, bound, row['expected']):
                    return settle(native._ANSWERED)
        except _RemoteUnavailable:
            if not called:
                return native._write(ctx, item_id, answer, native._NOT_SENT, ctx.clock.now(), why='no_record')
        except (ValueError, TypeError, KeyError, OSError, RecursionError):
            pass
        return settle(native._UNCERTAIN if called else native._GONE)
