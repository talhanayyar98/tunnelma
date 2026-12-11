def test_variable_exists():
    assert "minutes_per_day" in globals(), "Create a variable called minutes_per_day."


def test_value():
    assert minutes_per_day == 1440, f"minutes_per_day is {minutes_per_day!r}, but a day has 1440 minutes."


def test_is_a_whole_number():
    assert isinstance(minutes_per_day, int), "minutes_per_day should be a whole number (int)."
