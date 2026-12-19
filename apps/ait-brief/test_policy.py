import pytest

from agent import simulate
from policy import validate
from replay import Replay, sample
from tools import readers


@pytest.mark.parametrize(
    "change",
    [
        dict(ids=["위조"]),
        dict(action="침묵"),
        dict(question=""),
        dict(conflict="no"),
        dict(question="“존재하지 않는 원문”"),
    ],
)
def test_invalid(change):
    e = readers(Replay().receive(*sample(1)))[0]()
    data = simulate(e, [], "전체")
    with pytest.raises(ValueError):
        validate(dict(data, **change), e, [], "전체")
