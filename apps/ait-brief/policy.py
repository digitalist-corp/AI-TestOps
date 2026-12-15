FACTS = ("expected", "check", "step", "assertion")


def validate(data, evidence, history, pref):
    if set(data) != {
        "ids",
        "action",
        "reason",
        "question",
        "conflict",
        "uncertainty",
        "tools",
        "model",
    }:
        raise ValueError("카드 필드 오류")
    if set(data["ids"]) != {evidence["id"], *(x["id"] for x in history)}:
        raise ValueError("근거 불일치")
    if not all(
        isinstance(data[k], str) and data[k].strip()
        for k in ("question", "uncertainty", "reason")
    ):
        raise ValueError("카드 누락")
    if not isinstance(data["conflict"], bool):
        raise ValueError("충돌 판정 형식 오류")
    import re

    for field in ("question", "uncertainty", "reason"):
        for quote in re.findall(r"""["“‘'「](.+?)["”’'」]""", data[field]):
            if not any(quote in str(evidence[k] or "") for k in FACTS):
                raise ValueError("인용 불일치")
    previous = history[-1] if history else None
    changes = [k for k in FACTS if previous and previous.get(k) != evidence.get(k)]
    if not all(evidence.get(k) for k in FACTS[:3]):
        allowed = {"보류"}
    elif evidence["result"] == "성공":
        allowed = {"정정" if previous and previous["result"] == "실패" else "침묵"}
    elif previous and previous["result"] == "실패" and previous["status"] != "기록":
        allowed = {"정정" if changes else "침묵"}
    elif data["conflict"] is True or pref == "전체":
        allowed = {"즉시"}
    else:
        allowed = {"묶음"}
    if data["action"] not in allowed:
        raise ValueError("정책 충돌")
    return changes
