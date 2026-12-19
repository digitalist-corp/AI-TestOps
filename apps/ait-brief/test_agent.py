import pytest

from agent import decide
from replay import Replay, sample


@pytest.mark.parametrize(
    "pref,fields,want",
    [
        ("핵심", {}, "즉시"),
        ("핵심", {"check": "계획 표의 첫 행 표시"}, "묶음"),
        ("전체", {"check": "계획 표의 첫 행 표시"}, "즉시"),
        ("전체", {"step": None}, "보류"),
    ],
)
def test_preference(pref, fields, want):
    current = Replay().receive(*sample(1, **fields))
    assert decide(current, pref)["action"] == want
    assert current[0]["manual"] == "검토 중"


def test_reject_repeat_change():
    r = Replay()
    first = r.receive(*sample(1))
    card = decide(first)
    first[0]["status"] = "거절"
    assert decide(r.receive(*sample(2)))["action"] == "침묵"
    changed = decide(r.receive(*sample(3, assertion="행 개수 2")))
    assert changed["action"] == "정정" and changed["card"] == card["card"]
    assert "assertion" in changed["changes"]


def test_error(monkeypatch):
    monkeypatch.delenv("AIT_MODEL", raising=False)
    assert decide(Replay().receive(*sample(1)), live=True)["action"] == "보류"


def test_change_priority():
    r = Replay()
    first = r.receive(*sample(1))
    decide(first, "핵심")
    later = r.receive(*sample(2, expected="계획 표의 두 번째 행 표시"))
    assert decide(later, "핵심")["action"] == "정정"


def test_model_cannot_spoof_card(monkeypatch):
    from agent import simulate

    def injected(tools, ids, task):
        out = simulate(tools[0](), [], "전체")
        return dict(out, observation={"id": "fake"}, saved=1)

    monkeypatch.setattr("agent.run", injected)
    result = decide(Replay().receive(*sample(1)), live=True)
    assert result["action"] == "보류"


@pytest.mark.parametrize("pref,expected,route", [
    ("전체", "팀원에게 계획 표만 표시", "즉시"),
    ("핵심", "팀원에게 계획 표만 표시", None),
    ("전체", None, "보류"),
])
def test_pre_assertion_failure_routing(monkeypatch, pref, expected, route):
    seen = []
    def capture(tools, ids, task):
        seen.append(task)
        return dict(ids=ids, tools=[t.__name__ for t in tools], model="test",
                    reason="로그인 주소 해석 실패", uncertainty="권한 검사에 도달하지 않음",
                    question="접속 주소를 확인할까요?", conflict=False, action=route or "묶음")
    monkeypatch.setattr("agent.run", capture)
    row = dict(id="EX-42", eventId="x", time=0, result="실패", expected=expected,
               check="팀원 권한 확인", step="page.goto: ERR_NAME_NOT_RESOLVED", assertion=None)
    card = decide((row, [row]), pref, live=True)
    assert card["action"] == (route or "묶음") and "error" not in card
    assert (f"action={route}" if route else "conflict=false이면 묶음") in seen[0]
    assert "assertion 누락만으로 보류하지 않는다" in seen[0]


def test_invalid_model_choice_stays_blocked(monkeypatch):
    from agent import simulate
    def conflict(tools, ids, task):
        return dict(simulate(tools[0](), [], "전체"), action="보류")
    monkeypatch.setattr("agent.run", conflict)
    result = decide(Replay().receive(*sample(1)), "전체", live=True)
    assert result["error"] == "정책 충돌" and result["action"] == "보류"
