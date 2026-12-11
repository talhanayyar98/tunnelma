def grade(points):
    if points < 50:
        return "fail"
    if points < 80:
        return "pass"
    return "excellent"


print(grade(65))
