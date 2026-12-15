import pytest

from model import configured, run


def test_missing(monkeypatch):
    monkeypatch.delenv("AIT_MODEL", raising=False)
    with pytest.raises(ValueError, match="AIT_MODEL"):
        configured()


def test_tool_required():
    with pytest.raises(ValueError):
        run([], [], None)
