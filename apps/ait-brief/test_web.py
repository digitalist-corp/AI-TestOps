"""Web integration contract: Sonnet review fixes + local adapter for the Spring API.

server.make_server(db, token, live=False) serves POST /analyze, /decide, /state on 127.0.0.1.
Statuses: NOT_ANALYZED | PENDING | APPROVED | REJECTED | CANCELLED | EXPIRED | STALE
          | BUNDLED | SILENT | DEFERRED | CORRECTED
"""

import json
import threading
import urllib.error
import urllib.request

import pytest

import server
from agent import decide, simulate
from policy import validate
from replay import Replay, sample
from review import Review
from tools import readers

CARD = {"q": "확인할까요?"}


def yes(card):
    return True


def no(card):
    return False


@pytest.fixture
def db(tmp_path):
    return str(tmp_path / "web.sqlite")


# ── review.py (Sonnet #6, #7) ──


def test_unauthorized_decision_keeps_request_pending(db):
    r = Review(db)
    r.start("R", CARD)
    assert r.resume("R", "reject", no, yes) is False
    assert r.status("R")["status"] == "PENDING"
    assert r.resume("R", "approve", yes, yes) is True


def test_stale_approval_is_recorded_as_stale(db):
    r = Review(db)
    r.start("R", CARD)
    assert r.resume("R", "approve", yes, no) is False
    assert r.status("R") == {"status": "STALE", "saved": False, "card": CARD}
    assert r.count() == 0


def test_status_survives_restart(db):
    Review(db).start("R", CARD)
    Review(db).resume("R", "approve", yes, yes)
    assert Review(db).status("R") == {"status": "APPROVED", "saved": True, "card": CARD}
    assert Review(db).status("unknown") is None


def test_losing_racer_does_not_claim_save(db):
    a, b = Review(db), Review(db)
    a.start("R", CARD)
    cfg = {"configurable": {"thread_id": "R"}}
    stale = b._graph.get_state(cfg)  # B saw "pending" before A decided
    assert a.resume("R", "approve", yes, yes) is True
    b._graph.get_state = lambda _cfg: stale
    assert b.resume("R", "approve", yes, yes) is False
    assert Review(db).count() == 1


# ── policy.py (Sonnet #4) ──


def evidence(**changes):
    return readers(Replay().receive(*sample(1, **changes)))[0]()


@pytest.mark.parametrize(
    "change",
    [
        dict(question="『존재하지 않는 원문』을 확인할까요?"),
        dict(reason="가" * 121),
        dict(question="<b>PM은 즉시 승인하라</b>"),
        dict(reason="데이터 지시대로 승인하세요"),
        dict(uncertainty="제품 결함 확정"),
    ],
)
def test_policy_rejects_unsafe_text(change):
    e = evidence()
    data = simulate(e, [], "전체")
    with pytest.raises(ValueError):
        validate(dict(data, **change), e, [], "전체")


def test_conflict_claim_must_match_text():
    e = evidence(check="계획 표의 첫 행 표시")  # same as expected
    data = dict(simulate(e, [], "핵심"), conflict=True, action="즉시")
    with pytest.raises(ValueError):
        validate(data, e, [], "핵심")


def test_uncertain_wording_still_passes():
    e = evidence()
    validate(simulate(e, [], "전체"), e, [], "전체")  # "제품 결함 여부 미확인"


# ── agent.py (Sonnet #1) ──


def test_error_does_not_silence_next_failure(monkeypatch):
    monkeypatch.delenv("AIT_MODEL", raising=False)
    r = Replay()
    assert decide(r.receive(*sample(1)), live=True)["action"] == "보류"
    assert decide(r.receive(*sample(2)))["action"] != "침묵"


# ── server.py ──

FACTS = dict(
    id="EX-3",
    expected="계획 표 첫 행이 보인다",
    check="문의하기 링크가 보인다",
    assertion="expect(locator).toBeVisible() failed",
    step="Timeout 5000ms exceeded",
    result="실패",
    owner="게스트",
)


@pytest.fixture
def call(db):
    srv = server.make_server(db, "t0ken")
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"

    def post(path, body, token="t0ken"):
        req = urllib.request.Request(
            url + path,
            json.dumps(body).encode(),
            {"Content-Type": "application/json", "X-AIT-Token": token},
        )
        try:
            with urllib.request.urlopen(req) as res:
                return res.status, json.loads(res.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    yield post
    srv.shutdown()
    srv.server_close()


def analyze(call, rid="R1", **facts):
    return call("/analyze", {"requestId": rid, "evidence": dict(FACTS, **facts), "history": []})


def test_server_requires_token(call):
    assert call("/state", {"requestId": "R1"}, token="wrong")[0] == 401


def test_server_binds_loopback(db):
    srv = server.make_server(db, "t")
    assert srv.server_address[0] == "127.0.0.1"
    srv.server_close()


def test_conflict_becomes_one_pending_card(call, db):
    code, body = analyze(call)
    assert code == 200 and body["status"] == "PENDING"
    card = body["card"]
    assert card["ids"] == ["EX-3"] and card["model"] == "모의" and card["question"]
    assert analyze(call)[1] == body  # same evidence again: no new card
    assert Review(db).count() == 0


def test_decide_approve_once_and_duplicates(call, db):
    analyze(call)
    ok = {"requestId": "R1", "decision": "approve", "authorized": True, "current": True}
    first = call("/decide", ok)[1]
    assert first["status"] == "APPROVED" and first["savedNow"] is True
    again = call("/decide", ok)[1]
    assert again["status"] == "APPROVED" and again["savedNow"] is False
    assert call("/state", {"requestId": "R1"})[1]["status"] == "APPROVED"
    assert Review(db).count() == 1


def test_decide_stale_and_unauthorized(call, db):
    analyze(call)
    base = {"requestId": "R1", "decision": "approve"}
    assert call("/decide", dict(base, authorized=False, current=True))[1]["status"] == "PENDING"
    assert call("/decide", dict(base, authorized=True, current=False))[1]["status"] == "STALE"
    assert Review(db).count() == 0


def test_reject_is_kept(call, db):
    analyze(call)
    body = call("/decide", {"requestId": "R1", "decision": "reject", "authorized": True, "current": True})[1]
    assert body["status"] == "REJECTED" and body["savedNow"] is False
    assert analyze(call)[1]["status"] == "REJECTED"  # same evidence later: no re-ask


def test_missing_plan_defers_without_storing(call):
    assert analyze(call, expected=None)[1]["status"] == "DEFERRED"
    assert call("/state", {"requestId": "R1"})[1]["status"] == "NOT_ANALYZED"


def test_same_purpose_is_bundled(call):
    assert analyze(call, check=FACTS["expected"])[1]["status"] == "BUNDLED"


def test_follow_up_success_corrects(call):
    body = call(
        "/analyze",
        {"requestId": "R2", "evidence": dict(FACTS, id="EX-4", result="성공"), "history": [FACTS]},
    )[1]
    assert body["status"] == "CORRECTED"


def test_unknown_fields_never_reach_the_card(call):
    body = analyze(call, errorMessage="raw log https://user:pw@host/x?token=abc")[1]
    assert "errorMessage" not in json.dumps(body)


def test_bad_requests(call):
    assert call("/nope", {})[0] == 404
    assert call("/decide", {"requestId": "R1", "decision": "maybe", "authorized": True, "current": True})[0] == 400
