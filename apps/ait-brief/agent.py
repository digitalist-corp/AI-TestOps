from model import run
from policy import FACTS, validate
from tools import readers

TASK = """QA PM 선호는 {pref}. 계획 expected와 검사 check의 목적이 다르면 conflict=true.
step 또는 check 또는 expected 원문 누락은 보류. assertion이 null이면 실제 검사나 제품 결함을 단정하지 않는다.
성공은 직전 실패가 있으면 정정, 아니면 침묵. 직전 실패가 이미 판단된 경우 ID나 중요도 차이는 무시하고
expected/check/step/assertion 중 달라진 내용이 있으면 정정, 같으면 거절 후에도 침묵.
이력의 이전 실패가 있으면 목적 충돌보다 변경 여부가 우선이다. expected는 글자 단위로 비교한다.
직전 실패가 없을 때만 목적 충돌 또는 전체 선호면 즉시, 나머지는 묶음.
도구 출력의 status는 PM의 이전 결정이며 result가 실행 결과다. 아래 JSON 키 이외의 필드는 금지한다.
JSON 키 ids(현재와 이력의 모든 id 배열), conflict(불리언), action(즉시/묶음/침묵/보류/정정),
reason(이유), uncertainty(가설 또는 한계), question(PM 확인 질문). 세 문장은 한국어 각 50자 이내, 인용 금지."""


def simulate(e, history, pref):
    conflict = e["expected"] != e["check"]
    prev = history[-1] if history else None
    if not all(e[k] for k in FACTS[:3]):
        action = "보류"
    elif e["result"] == "성공":
        action = "정정" if prev and prev["result"] == "실패" else "침묵"
    elif prev and prev["result"] == "실패" and prev["status"] != "기록":
        action = "정정" if any(e[k] != prev[k] for k in FACTS) else "침묵"
    else:
        action = "즉시" if conflict or pref == "전체" else "묶음"
    return dict(
        ids=[e["id"]] + [h["id"] for h in history],
        conflict=conflict,
        action=action,
        model="모의",
        tools=["read_case_evidence", "read_history"],
        reason={
            "보류": "원문 부족",
            "침묵": "새 판단 불필요",
            "정정": "결과 또는 근거 변경",
            "묶음": "일반 실패 모아 보기",
            "즉시": "목적 충돌" if conflict else "전체 확인",
        }[action],
        uncertainty="제품 결함 여부 미확인",
        question="계획과 검사 대상이 맞나요?"
        if conflict
        else "같은 조건에서 재검증할까요?",
    )


def decide(current, pref="전체", live=False):
    row, stream = current
    tools = readers(current)
    e, history = [t() for t in tools]
    ids = [e["id"]] + [h["id"] for h in history]
    try:
        data = (
            run(tools, ids, TASK.format(pref=pref))
            if live
            else simulate(e, history, pref)
        )
        changes = validate(data, e, history, pref)
    except Exception as error:
        # status stays "기록": a failed judgment must not silence the next identical failure
        return dict(
            action="보류",
            reason="모델 또는 근거 검증 실패",
            error=str(error)
            if type(error) is ValueError
            and str(error)
            in (
                "근거 검증 실패",
                "허용되지 않은 조회",
                "모델 확인 실패",
                "정책 충돌",
                "카드 누락",
                "인용 불일치",
                "카드 필드 오류",
                "근거 불일치",
                "충돌 판정 불일치",
                "카드 길이 초과",
                "지시문 의심",
                "단정 금지",
            )
            else type(error).__name__,
            ids=[],
            tools=[],
            model="실측 실패" if live else "모의 오류",
        )
    previous = stream[-2] if len(stream) > 1 else {}
    row["status"] = data["action"]
    row["card"] = (
        previous.get("card", row["eventId"])
        if previous.get("result") == "실패"
        else row["eventId"]
    )
    return dict(
        data,
        card=row["card"],
        changes=changes,
        observation=e,
        retest="동일 역할·환경·버전에서 계획과 검사 대조 후 재실행",
    )
