import json
from pathlib import Path

from cli import ACTIONS, LABELS


def test_final_records():
    runs = sorted(Path("records").glob("live-*.json"))
    assert len(runs) == 3
    for path in runs:
        rows = json.loads(path.read_text())
        assert [r["case"] for r in rows] == LABELS
        assert [r["action"] for r in rows] == ACTIONS
        assert [r["saved"] for r in rows] == [0, 1] + [0] * 9
        for r in rows:
            assert "error" not in r
            assert r["model"] == "claude-opus-5-5"
            assert set(r["tools"]) == {"read_case_evidence", "read_history"}
            assert r["observation"]["id"] in r["ids"]
            assert r["saved"] == 0 or "approve" in r["signals"]
