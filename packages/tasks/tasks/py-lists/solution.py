def only_even(numbers):
    result = []
    for number in numbers:
        if number % 2 == 0:
            result.append(number)
    return result


print(only_even([1, 2, 3, 4, 6]))
