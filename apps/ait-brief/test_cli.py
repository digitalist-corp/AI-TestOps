from cli import demo


def test_suite(tmp_path):
    cases = demo(tmp_path, False)
    assert [c["action"] for c in cases] == [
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
    assert [c["saved"] for c in cases] == [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    assert cases[4]["signals"] == ["reject"]
    assert cases[-1]["changes"] == ["expected"]


def test_manual_decision(tmp_path):
    from cli import manual
    from review import Review

    path = str(tmp_path / "local.sqlite")
    assert manual(path, False, lambda _: "거절") == 0
    assert manual(path, False, lambda _: "승인") == 0
    assert Review(path).count() == 0


def test_manual_save(tmp_path):
    from cli import manual

    path = str(tmp_path / "local.sqlite")
    assert manual(path, False, lambda _: "승인") == 1
    assert manual(path, False, lambda _: "승인") == 1
