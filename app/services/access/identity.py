import secrets
import string


def new_session_id():
    alphabet = string.ascii_letters + string.digits
    while True:
        token = ''.join(secrets.choice(alphabet) for _ in range(40))
        if all(any(test(c) for c in token) for test in (str.islower, str.isupper, str.isdigit)):
            return token
