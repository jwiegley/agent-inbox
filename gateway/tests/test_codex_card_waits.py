"""A new card of a Codex session waits for a reading of that session only where the gateway's reader reads it (the
contracts' C8.27, C8.13's "Settled before it is shown"): a Codex session of hera's, under a reader that reads Codex
sessions. Anywhere else no reading is coming, and the card is shown at first sight."""
import dataclasses

from tests.test_one_row import CARD, row
from tests.test_piasks import PI, SID, T0, engine_of, state_of, tick

WAITS = True  # the settle's bounds as they are (`tests/conftest.py`)


def test_a_card_waits_for_a_reading_only_of_a_codex_session_that_the_reader_reads(tmp_path):
    listed = dataclasses.replace(PI, tool="codex")                   # the session that the card's row names
    codex = {SID: listed}
    ctx, engine = engine_of(tmp_path / "unread")                     # a reader with nothing that reads Codex
    tick(ctx, engine, T0 + 5, None, router_rows=[row()], sessions=codex)
    assert state_of(ctx, CARD) == ("open", "blocking", None)         # shown at once: no reading is coming
    ctx, engine = engine_of(tmp_path / "read")
    ctx.pinative.codex = object()                                    # and one that reads the Codex sessions of hera
    tick(ctx, engine, T0 + 5, None, router_rows=[row()], sessions=codex)
    assert state_of(ctx, CARD) is None                               # waits, so that the call's own item may claim it
    ctx, engine = engine_of(tmp_path / "far")
    ctx.pinative.codex = object()
    far = {SID: dataclasses.replace(listed, host="clio", remote="clio")}
    tick(ctx, engine, T0 + 5, None, router_rows=[row()], sessions=far)
    assert state_of(ctx, CARD) == ("open", "blocking", None)         # another host's Codex session is not read
