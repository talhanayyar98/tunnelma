def check(n, expected):
    got = sum_to(n)
    assert got == expected, f"sum_to({n}) returned {got!r}, expected {expected}."


def test_small():
    check(1, 1)
    check(3, 6)


def test_larger():
    check(10, 55)
    check(100, 5050)


def test_zero():
    check(0, 0)
