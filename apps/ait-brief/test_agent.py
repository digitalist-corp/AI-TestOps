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
