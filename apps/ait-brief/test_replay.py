import pytest

from replay import Replay, sample
from tools import readers


def test_order_and_duplicate():
    r = Replay()
    e, raw = sample(2)
    assert r.receive(e, raw, initial=True) is None
    assert r.receive(e, raw) is None
    assert r.receive(*sample(1)) is None
    current = r.receive(*sample(3))
    evidence, history = readers(current)
    assert evidence()["id"] == "E3"
    assert [h["id"] for h in history()] == ["E1", "E2"]


@pytest.mark.parametrize(
    "key",
    [
        "projectUid",
        "caseUid",
        "environment",
        "revision",
        "runRole",
        "executionId",
        "occurredAt",
    ],
)
def test_forged(key):
    e, raw = sample(1)
    with pytest.raises(ValueError):
        Replay().receive(dict(e, **{key: "other"}), raw)


@pytest.mark.parametrize(
    "key", ["projectUid", "caseUid", "environment", "revision", "runRole", "pm"]
)
def test_scope(key):
    r = Replay()
    r.receive(*sample(1))
    args = {"pm": "B"} if key == "pm" else {}
    other = sample(2, **({} if args else {key: "B"}))
    assert readers(r.receive(*other, **args))[1]() == []
