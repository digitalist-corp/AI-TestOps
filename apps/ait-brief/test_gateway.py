import json
from unittest.mock import patch, MagicMock
from model import configured, Reader
from langchain_core.messages import HumanMessage


def test_gateway_uses_only_named_readers(monkeypatch):
    monkeypatch.setenv("AIT_GATEWAY", "http://api:8080/internal/ait-brief/chat")
    monkeypatch.setenv("AIT_TOKEN", "x" * 32)
    assert configured() == "AI-TestOps"
    reader = Reader(model=configured(), allowed=["read_history"])
    with patch("urllib.request.urlopen") as send:
        send.return_value.__enter__.return_value.read.return_value = json.dumps({"calls":["read_history"]}).encode()
        response = reader._generate([HumanMessage(content="테스트")])
        assert response.generations[0].message.tool_calls[0]["name"] == "read_history"
        assert send.call_count == 1
