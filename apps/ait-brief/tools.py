def readers(current):
    row, stream = current

    def read_case_evidence() -> dict:
        """실행 당시의 계획, 검사 원문, 실패 단계와 수동 판정을 읽는다."""
        return {
            k: row.get(k)
            for k in (
                "id",
                "expected",
                "check",
                "assertion",
                "step",
                "manual",
                "owner",
                "result",
            )
        }

    def read_history() -> list:
        """같은 PM과 실행 조건의 이전 판단과 후속 결과를 읽는다."""
        return [
            dict(read, order="이전" if x["time"] < row["time"] else "후속")
            for x in stream
            if x is not row
            for read in [
                {
                    k: x.get(k)
                    for k in (
                        "id",
                        "expected",
                        "check",
                        "assertion",
                        "step",
                        "result",
                        "status",
                    )
                }
            ]
        ]

    return read_case_evidence, read_history
