def check(numbers, expected):
    got = average(list(numbers))
    assert isinstance(got, (int, float)) and abs(got - expected) < 1e-9, (
        f"average({numbers}) returned {got!r}, expected {expected}."
    )


def test_several_numbers():
    check([2, 4, 6], 4)
    check([1, 2], 1.5)


def test_one_number():
    check([5], 5)


def test_empty_list():
    check([], 0)
