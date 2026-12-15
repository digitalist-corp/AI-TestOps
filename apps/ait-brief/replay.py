import json
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

SCOPE = ("projectUid", "caseUid", "revision", "environment", "runRole")
FIELDS = (*SCOPE, "executionId", "eventId", "occurredAt")


def sample(i, **changes):
    raw = json.loads(
        Path(__file__).with_name("fixtures").joinpath("demo.json").read_text()
    )
    when = datetime(2026, 12, 15, tzinfo=timezone.utc) + timedelta(minutes=i)
    raw.update(
        id=f"E{i}",
        executionId=f"run-{i}",
        eventId=f"evt-{i}",
        occurredAt=when.isoformat(),
    )
    raw.update(changes)
    return {k: raw[k] for k in FIELDS}, raw


class Replay:
    def __init__(self):
        self.seen = set()
        self.streams = defaultdict(list)

    def receive(self, event, raw, pm="A", initial=False):
        if (
            set(event) != set(FIELDS)
            or any(
                not isinstance(v, str) or not v.strip() or raw.get(k) != v
                for k, v in event.items()
            )
            or not raw.get("id")
            or raw.get("result") not in ("성공", "실패")
        ):
            raise ValueError("실행 소속 또는 입력 오류")
        when = datetime.fromisoformat(event["occurredAt"])
        if not when.tzinfo:
            raise ValueError("시간대 누락")
        scope = (pm, *(event[k] for k in SCOPE))
        key = (pm, event["projectUid"], event["eventId"])
        if key in self.seen:
            return
        self.seen.add(key)
        stream = self.streams[scope]
        row = dict(raw, time=when, status="기록", pm=pm)
        stream.append(row)
        stream.sort(key=lambda x: x["time"])
        if initial or stream[-1] is not row:
            return
        return row, stream
