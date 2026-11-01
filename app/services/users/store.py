from contextlib import contextmanager
import json
import re
import threading
from app.common.config import TOKEN
from app.common.storage import StoreError, atomic_write

class AccessDenied(StoreError):
    pass


class UserStore:
    """Registered identities and separate page saves inside each UID directory."""
    PAGES = {'trophies': 'trophy.json', 'matrix': 'endstate-matrix.json'}
    def __init__(self, directory):
        self.directory = directory
        self.users_dir = directory / 'users'
        self.users_dir.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()

    def read_identities(self):
        return {path: path.read_bytes() for path in sorted(self.users_dir.glob('*/user.json'))}

    def read_files(self):
        files = self.read_identities()
        for main in list(files):
            for filename in self.PAGES.values():
                path = main.with_name(filename)
                if path.exists():
                    files[path] = path.read_bytes()
        return files

    def is_registered(self, sid):
        try:
            self.uid_for_session(sid)
            return True
        except AccessDenied:
            return False

    def uid_for_session(self, sid):
        with self.lock:
            try:
                records = self.decode_identities(self.read_identities())
            except (ValueError, KeyError, TypeError) as exc:
                raise StoreError('用户配置无效。') from exc
            uid, _ = self.resolve(records, sid)
            return uid

    @staticmethod
    def decode_identities(files):
        records, seen = {}, set()
        for path, content in files.items():
            if path.name != 'user.json':
                continue
            uid = path.parent.name
            record = json.loads(content)
            if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', uid):
                raise StoreError('存档目录名必须是 UID，只能使用字母、数字、下划线和连字符。')
            if (not isinstance(record, dict)
                    or set(record) != {'uid', 'session_ids'}
                    or record['uid'] != uid):
                raise StoreError(f'{path.name} 的 UID 或格式无效。')
            if not isinstance(record.get('session_ids'), list):
                raise StoreError(f'{path.name} 的 session_ids 必须是数组。')
            for sid in record['session_ids']:
                if not isinstance(sid, str) or not TOKEN.fullmatch(sid) or sid in seen:
                    raise StoreError('session_id 必须为 40 位大小写字母和数字，且不能重复绑定。')
                seen.add(sid)
            records[uid] = record
        return records

    def decode(self, files):
        records = self.decode_identities(files)
        for uid, record in records.items():
            path = self.users_dir / uid / 'user.json'
            for section, filename in self.PAGES.items():
                raw = files.get(path.with_name(filename))
                if raw is None:
                    raise StoreError(f'缺少 {uid}/{filename}。')
                record[section] = json.loads(raw)
            for section in ('trophies', 'matrix'):
                value = record.get(section)
                if not isinstance(value, dict) or 'updated_at' not in value or (value['updated_at'] is not None and not isinstance(value['updated_at'], str)):
                    raise StoreError(f'{path.name} 的 {section} 格式无效。')
            periods = record['matrix'].get('periods')
            if not isinstance(periods, dict) or any(not re.fullmatch(r'\d+\.\d+', pid) or not isinstance(teams, list) for pid, teams in periods.items()):
                raise StoreError(f'{path.name} 的 matrix.periods 格式无效。')
            roster = record['matrix'].get('roster')
            if not isinstance(roster, dict) or any(not re.fullmatch(r'\d+', cid) or not isinstance(build, dict) for cid, build in roster.items()):
                raise StoreError(f'{path.name} 的 matrix.roster 格式无效。')
            if record['matrix'].get('rover_gender') not in ('male', 'female'):
                raise StoreError(f'{path.name} 的 matrix.rover_gender 必须为 male 或 female。')
            completed = record['trophies'].get('completed')
            if not isinstance(completed, dict) or any(not re.fullmatch(r'\d+', k) or not isinstance(v, bool) for k, v in completed.items()):
                raise StoreError(f'{path.name} 的 completed 必须为成就 ID 到布尔值的对象。')
        return records

    @contextmanager
    def transaction(self):
        with self.lock:
            try:
                before = self.read_files()
                records = self.decode(before)
            except (ValueError, KeyError, TypeError, OSError) as exc:
                raise StoreError('无法读取用户 JSON，请检查 save/users/。原文件不会被重置。') from exc
            original = json.loads(json.dumps(records))
            yield records
            try:
                changed = {uid: record for uid, record in records.items() if record != original[uid]}
                if changed:
                    if self.read_files() != before:
                        raise StoreError('配置刚被手动修改，请重试；服务端未覆盖修改。')
                    for uid, record in changed.items():
                        folder = self.users_dir / uid
                        previous = self.split(original[uid])
                        for filename, value in self.split(record).items():
                            if value != previous[filename]:
                                atomic_write(folder / filename, value)
            except OSError as exc:
                raise StoreError('无法保存用户 JSON，请检查 save/users/。') from exc

    def resolve(self, records, sid):
        uid = next((uid for uid, user in records.items() if sid in user['session_ids']), None)
        record = records.get(uid)
        if record is None:
            raise AccessDenied('此浏览器未登记。')
        return uid, record

    @classmethod
    def split(cls, record):
        return {'user.json': {k: v for k, v in record.items() if k not in cls.PAGES},
                **{filename: record[section] for section, filename in cls.PAGES.items()}}
