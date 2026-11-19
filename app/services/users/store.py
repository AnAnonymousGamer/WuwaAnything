from contextlib import contextmanager
from datetime import UTC, datetime
import hashlib
import json
import threading

from app.common.config import TOKEN, USERNAME
from app.common.storage import StoreError, atomic_write
from app.services.access.passwords import PATTERN


def cookie_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


class AccessDenied(StoreError):
    pass


class UserStore:
    """Account credentials and UID ownership, stored by username."""
    def __init__(self, directory):
        self.directory = directory
        self.users_dir = directory / 'users'
        self.users_dir.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()

    def read_identities(self):
        return {path: path.read_bytes() for path in sorted(self.users_dir.glob('*.json'))}

    @staticmethod
    def decode_identities(files):
        records, cookies, uids = {}, set(), set()
        for path, content in files.items():
            username = path.stem
            record = json.loads(content)
            if (not USERNAME.fullmatch(username) or not isinstance(record, dict)
                    or set(record) != {'username', 'password', 'cookies', 'uids'}
                    or record['username'] != username):
                raise StoreError('账号文件名或格式无效。')
            if not isinstance(record['password'], str) or (record['password'] and not PATTERN.fullmatch(record['password'])):
                raise StoreError('password 必须是 scrypt 密码哈希。')
            if not isinstance(record['cookies'], list) or not isinstance(record['uids'], list):
                raise StoreError('cookies 和 uids 必须是数组。')
            for uid in record['uids']:
                # New UID input is validated at creation; existing records must remain deletable.
                if not isinstance(uid, str) or not uid.isascii() or not uid.isdecimal() or uid in uids:
                    raise StoreError('UID 格式无效或重复关联。')
                uids.add(uid)
            for cookie in record['cookies']:
                if (not isinstance(cookie, dict) or set(cookie) != {'hash', 'expires_at'}
                        or not isinstance(cookie['hash'], str) or not TOKEN.fullmatch(cookie['hash'])
                        or cookie['hash'] in cookies):
                    raise StoreError('登录凭证格式无效或重复。')
                try:
                    if datetime.fromisoformat(cookie['expires_at']).tzinfo is None:
                        raise ValueError
                except (ValueError, TypeError):
                    raise StoreError('登录凭证过期时间必须包含时区。') from None
                cookies.add(cookie['hash'])
            records[username] = record
        return records

    def identities(self):
        try:
            return self.decode_identities(self.read_identities())
        except (ValueError, KeyError, TypeError) as exc:
            raise StoreError('账号配置无效。') from exc

    def identity_for_cookie(self, token):
        with self.lock:
            username, account = self.resolve(self.identities(), token)
            return {'username': username, 'uids': account['uids'].copy()}

    @contextmanager
    def identities_transaction(self):
        with self.lock:
            before = self.read_identities()
            records = self.decode_identities(before)
            original = json.loads(json.dumps(records))
            yield records
            if records != original:
                if self.read_identities() != before:
                    raise StoreError('配置刚被手动修改，请重试。')
                for username, record in records.items():
                    if record != original[username]:
                        atomic_write(self.users_dir / (username + '.json'), record)

    def resolve(self, records, token):
        if isinstance(token, str) and TOKEN.fullmatch(token):
            digest, current = cookie_hash(token), datetime.now(UTC)
            for username, record in records.items():
                if any(item['hash'] == digest and datetime.fromisoformat(item['expires_at']) > current
                       for item in record['cookies']):
                    return username, record
        raise AccessDenied('请先登录。')
