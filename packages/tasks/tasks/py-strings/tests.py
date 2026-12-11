def check(text, expected):
    got = count_vowels(text)
    assert got == expected, f"count_vowels({text!r}) returned {got!r}, expected {expected}."


def test_lowercase():
    check("banana", 3)
    check("rhythm", 0)


def test_capitals():
    check("PYTHON is fun", 3)
    check("AEIOU aeiou", 10)


def test_empty():
    check("", 0)
