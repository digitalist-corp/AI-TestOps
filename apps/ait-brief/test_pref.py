"""Per-user, per-preference judgments on top of the shared review gate.

/analyze and /state take userKey (non-empty string) and pref ("전체" | "핵심", default "핵심").
- A judgment is stored per (requestId, userKey, pref): the same request again never re-runs the agent,
  even after a restart. A different pref gets its own new judgment.
- Approve/reject stay keyed by requestId alone: one shared decision, saved at most once.
- A failed judgment is never stored, so the next request retries.
- Without userKey the adapter behaves exactly as before (nothing extra stored).
"""

import json
import threading
import urllib.request

import pytest

import server
from review import Review
from test_web import FACTS, call, db  # noqa: F401  (fixtures)

SAME = dict(FACTS, check=FACTS["expected"])  # no purpose conflict: 핵심 → 묶음, 전체 → 즉시


@pytest.fixture
def runs(monkeypatch):
    calls = []
    real = server.decide

    def counting(current, pref="전체", live=False):
        calls.append(pref)
        return real(current, pref, live)

    monkeypatch.setattr(server, "decide", counting)
    return calls


def ask(call, user, pref=None, rid="R1", facts=SAME):
    body = {"requestId": rid, "evidence": facts, "history": [], "userKey": user}
    if pref:
        body["pref"] = pref
    return call("/analyze", body)


def state(call, user, pref=None, rid="R1"):
    body = {"requestId": rid, "userKey": user}
    if pref:
        body["pref"] = pref
    return call("/state", body)[1]


def decide(call, decision, rid="R1"):
    return call("/decide", {"requestId": rid, "decision": decision, "authorized": True, "current": True})[1]


def test_non_immediate_judgment_is_stored_per_user_and_pref(call, runs):
    first = ask(call, "pm-a", "핵심")
    assert first[0] == 200 and first[1]["status"] == "BUNDLED"
    assert ask(call, "pm-a", "핵심")[1] == first[1]
    assert state(call, "pm-a", "핵심") == first[1]
    assert runs == ["핵심"]  # second request and state cost no agent call


def test_other_user_gets_own_judgment(call, runs):
    ask(call, "pm-a", "핵심")
    assert state(call, "pm-b", "핵심") == {"status": "NOT_ANALYZED"}
    assert ask(call, "pm-b", "핵심")[1]["status"] == "BUNDLED"
    assert runs == ["핵심", "핵심"]


def test_pref_change_allows_a_new_judgment_and_old_one_is_kept(call, runs, db):
    assert ask(call, "pm-a", "핵심")[1]["status"] == "BUNDLED"
    assert ask(call, "pm-a", "전체")[1]["status"] == "PENDING"
    assert ask(call, "pm-a", "핵심")[1]["status"] == "BUNDLED"  # back again: stored, no call
    assert ask(call, "pm-a", "전체")[1]["status"] == "PENDING"
    assert runs == ["핵심", "전체"]
    assert Review(db).count() == 0


def test_stored_judgment_survives_restart(db, runs):
    for _ in range(2):  # second round is a new server on the same SQLite file
        srv = server.make_server(db, "t0ken")
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        req = urllib.request.Request(
            f"http://127.0.0.1:{srv.server_address[1]}/analyze",
            json.dumps(dict(requestId="R1", evidence=SAME, userKey="u")).encode(),
            {"X-AIT-Token": "t0ken"},
        )
        with urllib.request.urlopen(req) as res:
            assert json.loads(res.read())["status"] == "BUNDLED"
        srv.shutdown()
        srv.server_close()
    assert runs == ["핵심"]


def test_shared_request_is_decided_once_for_all_users(call, runs, db):
    assert ask(call, "pm-a", "전체")[1]["status"] == "PENDING"
    assert ask(call, "pm-b", "전체")[1]["status"] == "PENDING"  # same shared card
    first, second = decide(call, "approve"), decide(call, "reject")
    assert first["savedNow"] is True and second["savedNow"] is False
    for user, pref in [("pm-a", "전체"), ("pm-b", "전체"), ("pm-a", "핵심"), ("pm-c", "핵심")]:
        assert state(call, user, pref)["status"] == "APPROVED"
        assert ask(call, user, pref)[1]["status"] == "APPROVED"  # final decision: no re-judgment
    assert Review(db).count() == 1
    assert runs == ["전체", "전체"]


def test_rejection_is_never_asked_again_even_after_pref_change(call, runs):
    ask(call, "pm-a", "전체")
    decide(call, "reject")
    assert ask(call, "pm-a", "핵심")[1]["status"] == "REJECTED"
    assert ask(call, "pm-b", "전체")[1]["status"] == "REJECTED"
    assert runs == ["전체"]


def test_failed_judgment_is_not_stored_and_can_retry(call, monkeypatch):
    real, calls = server.decide, []

    def flaky(current, pref="전체", live=False):
        calls.append(pref)
        if len(calls) == 1:
            return dict(action="보류", reason="모델 또는 근거 검증 실패", error="모델 확인 실패", ids=[], tools=[], model="실측 실패")
        return real(current, pref, live)

    monkeypatch.setattr(server, "decide", flaky)
    assert ask(call, "pm-a", "핵심")[1]["status"] == "DEFERRED"
    assert state(call, "pm-a", "핵심") == {"status": "NOT_ANALYZED"}
    assert ask(call, "pm-a", "핵심")[1]["status"] == "BUNDLED"
    assert len(calls) == 2


def test_crash_while_judging_stores_nothing_and_can_retry(call, monkeypatch):
    real, calls = server.decide, []

    def crash_once(current, pref="전체", live=False):
        calls.append(pref)
        if len(calls) == 1:
            raise RuntimeError("boom")
        return real(current, pref, live)

    monkeypatch.setattr(server, "decide", crash_once)
    code, body = ask(call, "pm-a", "핵심")
    assert code == 500 and body == {"error": "RuntimeError"}
    assert ask(call, "pm-a", "핵심")[1]["status"] == "BUNDLED"


def test_user_key_is_not_stored_in_plain_text(call, db):
    ask(call, "pm-secret-name", "핵심")
    with open(db, "rb") as f:
        assert b"pm-secret-name" not in f.read()


@pytest.mark.parametrize(
    "extra",
    [dict(userKey=""), dict(userKey=7), dict(userKey="x" * 257), dict(pref="중요"), dict(pref=None)],
)
def test_bad_user_key_or_pref_is_rejected(call, extra):
    for path in ("/analyze", "/state"):
        body = dict({"requestId": "R1", "evidence": SAME, "history": [], "userKey": "u"}, **extra)
        assert call(path, body)[0] == 400


def test_without_user_key_nothing_extra_is_stored(call, runs):
    legacy = {"requestId": "R1", "evidence": SAME, "history": []}
    assert call("/analyze", legacy)[1]["status"] == "BUNDLED"
    assert call("/analyze", legacy)[1]["status"] == "BUNDLED"
    assert call("/state", {"requestId": "R1"})[1] == {"status": "NOT_ANALYZED"}
    assert runs == ["핵심", "핵심"]  # legacy behaviour: re-judged every time
