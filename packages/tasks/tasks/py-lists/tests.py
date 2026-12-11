def check(numbers, expected):
    got = only_even(list(numbers))
    assert got == expected, f"only_even({numbers}) returned {got!r}, expected {expected}."


def test_mixed():
    check([1, 2, 3, 4, 6], [2, 4, 6])


def test_none_even_and_empty():
    check([7, 9], [])
    check([], [])


def test_negative_and_zero():
    check([-4, -3, 0, 5], [-4, 0])


def test_input_unchanged():
    numbers = [1, 2, 3, 4]
    only_even(numbers)
    assert numbers == [1, 2, 3, 4], "only_even changed the list it was given; build a new list instead."
