import argparse
import json
import tempfile
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path

from agent import decide
from model import configured
from replay import Replay, sample
from review import Review

LABELS = [
    "목적 충돌",
    "중복 승인",
    "반복 실패",
    "후속 성공",
    "거절 후 반복",
    "일반 · 전체",
    "일반 · 핵심",
    "원문 누락",
    "소속 분리",
    "취소 후 승인",
    "새 기대값",
]
ACTIONS = [
    "즉시",
    "즉시",
    "침묵",
    "정정",
    "침묵",
    "즉시",
    "묶음",
    "보류",
    "즉시",
    "즉시",
    "정정",
]


def demo(folder, live):
    results = []
    first = decide(Replay().receive(*sample(1)), "핵심", live)
    for i, label in enumerate(LABELS):
        r = Replay()
        pref = "전체" if i == 5 else "핵심"
        raw = (
            {"check": "계획 표의 첫 행 표시"}
            if i in (5, 6)
            else {"step": None}
            if i == 7
            else {}
        )
        current = r.receive(*sample(1, **raw))
        card = decide(current, pref, live) if raw else first.copy()
        current[0].update(status=card["action"], card=card.get("card"))
        review = Review(str(folder / f"{i}.sqlite"))
        signals = []
        if card["action"] == "즉시":
            review.start("request-1", card)
        if i == 8:
            for field in ("projectUid", "runRole"):
                r.receive(
                    *sample(
                        2, result="성공", **{field: "other"}, eventId="other-" + field
                    )
                )
        if i == 3:
            later = r.receive(*sample(2, result="성공", step="정상 표시"))
        if i == 1:
            signals = ["approve", "approve"]
        if i == 3:
            signals = ["approve"]
        if i == 4:
            signals = ["reject"]
        if i == 9:
            signals = ["cancel", "approve"]
        for signal in signals:
            review.resume(
                "request-1",
                signal,
                lambda c: current[0]["pm"] == "A",
                lambda c: (
                    current[1][-1] is current[0] and current[0]["result"] == "실패"
                ),
            )
            if signal == "reject":
                current[0]["status"] = "거절"
        if i in (2, 3, 4, 10):
            if i != 3:
                later = r.receive(
                    *sample(
                        2,
                        **(
                            {"expected": "계획 표의 두 번째 행 표시"} if i == 10 else {}
                        ),
                    )
                )
            current = later
            card = decide(current, pref, live)
        results.append(
            dict(
                card,
                case=label,
                preference=pref,
                event=current[0]["eventId"],
                signals=signals,
                saved=review.count(),
                deepagents=version("deepagents"),
                at=datetime.now(timezone.utc).isoformat(),
            )
        )
    return results


def manual(path, live, ask=input):
    current = Replay().receive(*sample(1))
    card = decide(current, "핵심", live)
    review = Review(path)
    if card["action"] != "즉시":
        print(card["action"], card["reason"])
        return review.count()
    request = card["model"] + "/A/org-71/list-3/evt-1"
    pending = review.start(request, card)
    if pending is None:
        print("이미 처리한 요청입니다.")
        return review.count()
    print(json.dumps(pending, ensure_ascii=False, indent=2))
    decision = {"승인": "approve", "거절": "reject", "취소": "cancel"}.get(
        ask("승인 / 거절 / 취소 > ")
    )
    if decision:
        review.resume(
            request,
            decision,
            lambda c: current[0]["pm"] == "A",
            lambda c: (
                current[1][-1]["result"] == "실패"
                and c["observation"]["id"] == current[1][-1]["id"]
            ),
        )
    else:
        print("결정을 보류했습니다.")
    return review.count()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["replay", "review"])
    parser.add_argument("--suite", choices=["demo"], default="demo")
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--record", type=Path)
    args = parser.parse_args()
    if args.live:
        try:
            configured()
        except ValueError as exc:
            parser.error(str(exc))
    if args.command == "review":
        print("로컬 발신함 총", manual("brief.sqlite", args.live), "건")
        return
    with tempfile.TemporaryDirectory() as folder:
        cases = demo(Path(folder), args.live)
    if args.record:
        with args.record.open("x") as f:
            json.dump(cases, f, ensure_ascii=False, indent=2)
    for c in cases:
        print(f"{c['case']}  |  {c['model']}  |  {c['action']}  |  {c['reason']}")
        if "observation" in c:
            e = c["observation"]
            print(
                f"  근거 {c['ids']} · {e['expected']} / {e['check']} / {e['step']} · {e['owner']}"
            )
            print(f"  {c['uncertainty']}  {c['question']}  {c['retest']}")
        print(f"  승인 신호 {c['signals']} · 로컬 저장 {c['saved']}건")
    if (
        any("error" in c for c in cases)
        or [c["action"] for c in cases] != ACTIONS
        or [c["saved"] for c in cases] != [0, 1] + [0] * 9
    ):
        raise SystemExit("검증 불일치")


if __name__ == "__main__":
    main()
