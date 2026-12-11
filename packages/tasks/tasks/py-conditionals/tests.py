def check(points, expected):
    got = grade(points)
    assert got == expected, f"grade({points}) returned {got!r}, expected {expected!r}."


def test_fail():
    check(0, "fail")
    check(49, "fail")


def test_pass():
    check(50, "pass")
    check(79, "pass")


def test_excellent():
    check(80, "excellent")
    check(100, "excellent")
