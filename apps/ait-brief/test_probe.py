import pytest

from model import configured, run


def test_missing(monkeypatch):
    monkeypatch.delenv("AIT_MODEL", raising=False)
    with pytest.raises(ValueError, match="AIT_MODEL"):
        configured()


def test_tool_required():
    with pytest.raises(ValueError):
        run([], [], None)


def test_probe_formats_do_not_compete(monkeypatch):
    import model

    def check(tools, required, task):
        assert '"ids"' not in task.split("JSON 키")[0]
        assert '"ids"' in task
        assert tools[0]()["id"] == required[0]

    monkeypatch.setattr(model, "run", check)
    model.probe()
