def average(numbers):
    if len(numbers) == 0:
        return 0
    total = 0
    for i in range(len(numbers)):
        total += numbers[i]
    return total / len(numbers)


print(average([2, 4, 6]))
