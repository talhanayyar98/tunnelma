def close(a, b):
    return isinstance(a, (int, float)) and abs(a - b) < 1e-9


def test_to_fahrenheit():
    for c, f in [(0, 32), (100, 212), (-40, -40), (37, 98.6)]:
        got = to_fahrenheit(c)
        assert close(got, f), f"to_fahrenheit({c}) returned {got!r}, expected {f}."


def test_to_celsius():
    for f, c in [(32, 0), (212, 100), (-40, -40)]:
        got = to_celsius(f)
        assert close(got, c), f"to_celsius({f}) returned {got!r}, expected {c}."


def test_round_trip():
    for c in [-12.5, 0, 21, 300]:
        got = to_celsius(to_fahrenheit(c))
        assert close(got, c), f"to_celsius(to_fahrenheit({c})) returned {got!r}, expected {c}."
