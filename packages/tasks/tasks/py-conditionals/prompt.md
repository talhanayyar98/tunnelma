# Grading points

Write a function `grade(points)` that turns exam points (0–100) into a result:

| Points     | Result        |
| ---------- | ------------- |
| below 50   | `"fail"`      |
| 50 to 79   | `"pass"`      |
| 80 or more | `"excellent"` |

```python
grade(49)  # "fail"
grade(50)  # "pass"
grade(80)  # "excellent"
```

Watch the boundaries: 50 is a pass and 80 is excellent.
