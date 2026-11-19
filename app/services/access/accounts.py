from datetime import UTC, datetime
import secrets
import time

from app.common.config import USERNAME
from app.services.access.passwords import hash_password, verify_password
from app.services.users.store import cookie_hash


def year_later(current):
    try:
        return current.replace(year=current.year + 1)
    except ValueError:
        return current.replace(year=current.year + 1, day=28)


class LoginThrottled(Exception):
    pass


class Accounts:
    def __init__(self, users):
        self.users = users
        self.failures = {}

    def check_attempts(self, username):
        now = time.monotonic()
        self.failures = {key: value for key, value in self.failures.items() if value[1] > now}
        if self.failures.get(username, (0, 0))[0] >= 5:
            raise LoginThrottled('尝试次数过多，请一分钟后重试。')

    def reject(self, username):
        count, until = self.failures.get(username, (0, time.monotonic() + 60))
        if len(self.failures) >= 1024:
            self.failures.pop(next(iter(self.failures)))
        self.failures[username] = (count + 1, until)
        raise ValueError('用户名或密码错误。')

    def login(self, username, password, previous):
        if not isinstance(username, str) or not USERNAME.fullmatch(username):
            raise ValueError('用户名或密码错误。')
        with self.users.identities_transaction() as records:
            self.check_attempts(username)
            account = records.get(username)
            if not verify_password(password, account['password'] if account else ''):
                self.reject(username)
            self.failures.pop(username, None)
            issued = datetime.now(UTC).replace(microsecond=0)
            expires = year_later(issued)
            token = secrets.token_hex(32)
            previous_hash = cookie_hash(previous)
            # Re-login replaces this browser's credential, not other devices'.
            for record in records.values():
                record['cookies'] = [item for item in record['cookies']
                                     if item['hash'] != previous_hash
                                     and datetime.fromisoformat(item['expires_at']) > issued]
            account['cookies'].append({'hash': cookie_hash(token), 'expires_at': expires.isoformat()})
        return token, issued, expires

    def logout(self, token):
        username = None
        with self.users.identities_transaction() as records:
            for key, account in records.items():
                remaining = [item for item in account['cookies'] if item['hash'] != cookie_hash(token)]
                if remaining != account['cookies']:
                    account['cookies'] = remaining
                    username = key
        return username

    def change_password(self, token, current, password):
        with self.users.identities_transaction() as records:
            username, account = self.users.resolve(records, token)
            self.check_attempts(username)
            if not verify_password(current, account['password']):
                self.reject(username)
            account['password'] = hash_password(password)
            account['cookies'] = []
            self.failures.pop(username, None)
        return username

    def clear_expired(self):
        current = datetime.now(UTC)
        with self.users.identities_transaction() as records:
            for account in records.values():
                account['cookies'] = [item for item in account['cookies']
                                     if datetime.fromisoformat(item['expires_at']) > current]
