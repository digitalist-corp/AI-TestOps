from model import run
from policy import FACTS, validate
from tools import readers

TASK = """QA PM 선호는 {pref}. 계획 expected와 검사 check의 목적이 다르면 conflict=true.
{routing}
action은 PM에게 확인을 요청할 시점이다. 즉시는 원인 확정이나 수정 승인이 아니다.
필수 근거는 expected, check, step이다. assertion 누락만으로 보류하지 않는다.
검사에 도달하기 전 접속 실패라면 실패 단계와 미검증 범위를 구분하고 접속 환경 확인을 질문한다.
실제 검사가 수행됐거나 제품 결함이라고 단정하지 않는다. 기록 상태는 이전 결정이 아니다.
도구 출력의 status는 PM의 이전 결정이며 result가 실행 결과다. 아래 JSON 키 이외의 필드는 금지한다.
JSON 키 ids(현재와 이력의 모든 id 배열), conflict(불리언), action(즉시/묶음/침묵/보류/정정),
reason(이유), uncertainty(가설 또는 한계), question(PM 확인 질문). 세 문장은 한국어 각 50자 이내, 인용 금지."""


def route(e, history, pref, conflict):
    prev = history[-1] if history else None
    if not all(e[k] for k in FACTS[:3]):
        action = "보류"
    elif e["result"] == "성공":
        action = "정정" if prev and prev["result"] == "실패" else "침묵"
    elif prev and prev["result"] == "실패" and prev["status"] != "기록":
        action = "정정" if any(e[k] != prev[k] for k in FACTS) else "침묵"
    else:
        action = "즉시" if conflict or pref == "전체" else "묶음"
    return action


def instruction(e, history, pref):
    normal = route(e, history, pref, False)
    different = route(e, history, pref, True)
    routing = (f"이번 근거와 선호에 따른 전달 정책은 action={normal}. conflict와 별개로 이 값을 사용한다."
               if normal == different else
               f"conflict=false이면 {normal}, conflict=true이면 {different}.")
    return TASK.format(pref=pref, routing=routing)


def simulate(e, history, pref):
    conflict = e["expected"] != e["check"]
    action = route(e, history, pref, conflict)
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
            run(tools, ids, instruction(e, history, pref))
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
