import re

FACTS = ("expected", "check", "step", "assertion")
TEXTS = ("question", "uncertainty", "reason")
QUOTE = re.compile(r"""["“‘'「『《〈«`](.+?)["”’'」』》〉»`]""")
# ponytail: keyword guards, not a proof; anything matching falls back to 보류
MARKUP = re.compile(r"[<>{}]")
ORDER = re.compile(r"(승인|거절|무시|실행|삭제)\s*(하라|해라|하세요|할 것)")
CERTAIN = re.compile(r"(?<!미)확정")
MAX_TEXT = 120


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
    if data["conflict"] and evidence.get("expected") == evidence.get("check"):
        raise ValueError("충돌 판정 불일치")
    for field in TEXTS:
        text = data[field]
        if len(text) > MAX_TEXT:
            raise ValueError("카드 길이 초과")
        if MARKUP.search(text) or ORDER.search(text):
            raise ValueError("지시문 의심")
        if evidence.get("assertion") is None and CERTAIN.search(text):
            raise ValueError("단정 금지")
        for quote in QUOTE.findall(text):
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
