"""#211 contract: approval interrupt, SQLite outbox, exactly-once save.

Review(path).start(request_id, card: dict)
Review(path).resume(request_id, decision, authorized, current) -> bool (saved by this call)
    decision: "approve" | "reject" | "cancel" | "expire"
    authorized(card) -> bool, current(card) -> bool  (re-checked right before approval)
Review(path).count() -> total saved requests
Saved card is the original dict, stored as JSON in review_decisions.card.
"""

import json
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest

from review import Review

CARD = {
    "caseUid": "C-1",
    "question": "계획과 검사 설명이 다릅니다. 확인할까요?",
    "evidence": ["E1", "E2"],
}


def yes(card):
    return True


def no(card):
    return False


@pytest.fixture
def db(tmp_path):
    return str(tmp_path / "review.sqlite")


def saved_cards(path):
    with sqlite3.connect(path) as conn:
        return [
            json.loads(c)
            for (c,) in conn.execute(
                "SELECT card FROM review_decisions WHERE card IS NOT NULL"
            )
        ]


def test_start_pauses_without_saving(db):
    r = Review(db)
    r.start("R1", CARD)
    assert r.count() == 0


def test_approve_saves_original_card_once(db):
    r = Review(db)
    r.start("R1", CARD)
    assert r.resume("R1", "approve", yes, yes) is True
    assert r.count() == 1
    assert saved_cards(db) == [CARD]


def test_duplicate_approve_saves_once(db):
    r = Review(db)
    r.start("R1", CARD)
    r.resume("R1", "approve", yes, yes)
    assert r.resume("R1", "approve", yes, yes) is False
    assert r.count() == 1


@pytest.mark.parametrize("decision", ["reject", "cancel", "expire"])
def test_non_approval_saves_nothing_and_blocks_late_approve(db, decision):
    r = Review(db)
    r.start("R1", CARD)
    assert r.resume("R1", decision, yes, yes) is False
    assert r.resume("R1", "approve", yes, yes) is False
    assert r.count() == 0


def test_lost_permission_saves_nothing(db):
    r = Review(db)
    r.start("R1", CARD)
    assert r.resume("R1", "approve", no, yes) is False
    assert r.count() == 0


def test_resolved_before_approval_saves_nothing(db):
    r = Review(db)
    r.start("R1", CARD)
    assert r.resume("R1", "approve", yes, no) is False
    assert r.count() == 0


def test_checks_run_at_resume_with_card(db):
    state = {"allowed": True}
    seen = []

    def authorized(card):
        seen.append(card)
        return state["allowed"]

    r = Review(db)
    r.start("R1", CARD)
    state["allowed"] = False  # permission revoked after the card was raised
    assert r.resume("R1", "approve", authorized, yes) is False
    assert seen == [CARD]
    assert r.count() == 0


def test_check_error_keeps_request_pending(db):
    def boom(card):
        raise RuntimeError("history unavailable")

    r = Review(db)
    r.start("R1", CARD)
    with pytest.raises(RuntimeError):
        r.resume("R1", "approve", yes, boom)
    assert r.resume("R1", "approve", yes, yes) is True
    assert r.count() == 1


def test_unknown_request_and_bad_decision(db):
    r = Review(db)
    assert r.resume("nope", "approve", yes, yes) is False
    r.start("R1", CARD)
    with pytest.raises(ValueError):
        r.resume("R1", "maybe", yes, yes)
    assert r.count() == 0


def test_card_must_be_dict(db):
    with pytest.raises(TypeError):
        Review(db).start("R1", ["not", "a", "dict"])


def test_restart_keeps_first_card(db):
    r = Review(db)
    r.start("R1", CARD)
    r.start("R1", {"caseUid": "C-2"})  # same request id: first card wins
    r.resume("R1", "approve", yes, yes)
    assert saved_cards(db) == [CARD]


def test_restart_does_not_reopen_decided_request(db):
    r = Review(db)
    r.start("R1", CARD)
    r.resume("R1", "reject", yes, yes)
    r.start("R1", CARD)  # re-raising a rejected request does not reopen it
    assert r.resume("R1", "approve", yes, yes) is False
    assert r.count() == 0


def test_pending_survives_process_restart(db):
    Review(db).start("R1", CARD)
    r2 = Review(db)  # new process: state comes from SqliteSaver
    assert r2.resume("R1", "approve", yes, yes) is True
    assert Review(db).resume("R1", "approve", yes, yes) is False
    assert Review(db).count() == 1
    assert saved_cards(db) == [CARD]


def test_concurrent_approvals_same_instance_save_once(db):
    r = Review(db)
    r.start("R1", CARD)
    with ThreadPoolExecutor(8) as pool:
        results = list(
            pool.map(lambda _: r.resume("R1", "approve", yes, yes), range(8))
        )
    assert results.count(True) == 1
    assert r.count() == 1


def test_concurrent_approvals_across_instances_save_once(db):
    Review(db).start("R1", CARD)
    barrier = threading.Barrier(4)

    def approve(_):
        r = Review(db)
        barrier.wait()
        return r.resume("R1", "approve", yes, yes)

    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(approve, range(4)))
    assert results.count(True) == 1
    assert Review(db).count() == 1


def test_concurrent_cancel_and_approve_first_decision_wins(db):
    Review(db).start("R1", CARD)
    barrier = threading.Barrier(2)

    def act(decision):
        r = Review(db)
        barrier.wait()
        return r.resume("R1", decision, yes, yes)

    with ThreadPoolExecutor(2) as pool:
        approved, cancelled = pool.map(act, ["approve", "cancel"])
    with sqlite3.connect(db) as conn:
        ((decision, card),) = conn.execute(
            "SELECT decision, card FROM review_decisions"
        ).fetchall()
    assert cancelled is False
    assert (decision == "approve") == approved == (card is not None)
    assert Review(db).count() == (1 if approved else 0)
