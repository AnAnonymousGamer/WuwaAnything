"""UID creation and isolated trophy/matrix saves."""
from contextlib import contextmanager
from copy import deepcopy
import json
import os
import re

from app.common.config import UID
from app.common.storage import StoreError, atomic_write
from app.services.users.store import AccessDenied


class UidExists(ValueError):
    pass


class UidNotOwned(ValueError):
    pass


class Profiles:
    PAGES = {'trophies': 'trophy.json', 'matrix': 'endstate-matrix.json'}

    def __init__(self, users):
        self.users = users
        self.directory = users.directory / 'uids'
        self.directory.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def empty():
        return {'trophies': {'completed': {}, 'updated_at': None},
                'matrix': {'rover_gender': 'female', 'periods': {}, 'updated_at': None, 'roster': {}}}

    def create(self, token, uid):
        if not isinstance(uid, str) or not UID.fullmatch(uid):
            raise ValueError('UID 必须为 9 位数字。')
        folder = self.directory / uid
        created = False
        try:
            with self.users.identities_transaction() as accounts:
                _, account = self.users.resolve(accounts, token)
                if any(uid in item['uids'] for item in accounts.values()):
                    raise UidExists('该 UID 已存在。')
                try:
                    folder.mkdir()
                except FileExistsError:
                    raise UidExists('该 UID 已存在。') from None
                created = True
                if os.geteuid() == 0:
                    owner = self.directory.stat()
                    os.chown(folder, owner.st_uid, owner.st_gid)
                for section, filename in self.PAGES.items():
                    atomic_write(folder / filename, self.empty()[section])
                account['uids'].append(uid)
                result = account['uids'].copy()
            return result
        except Exception:
            # Only remove files belonging to this failed creation, never an existing UID.
            if created:
                for filename in self.PAGES.values():
                    (folder / filename).unlink(missing_ok=True)
                folder.rmdir()
            raise

    def delete(self, token, uid):
        folder = None
        deleted = {}
        owner = None
        with self.users.lock:
            try:
                with self.users.identities_transaction() as accounts:
                    _, account = self.users.resolve(accounts, token)
                    if uid not in account['uids']:
                        raise UidNotOwned('无法访问该 UID。')
                    folder = self.directory / uid
                    if folder.is_symlink():
                        raise StoreError('UID 存档目录无效。')
                    if folder.exists():
                        owner = folder.stat()
                        files = list(folder.iterdir())
                        if any(not path.is_file() or path.is_symlink() for path in files):
                            raise StoreError('UID 存档目录无效。')
                        contents = {path: path.read_bytes() for path in files}
                        for path, content in contents.items():
                            path.unlink()
                            deleted[path] = content
                        folder.rmdir()
                    account['uids'].remove(uid)
                    result = account['uids'].copy()
                return result
            except Exception:
                # Keep rollback in memory; never create backup or lock files.
                if owner is not None:
                    folder.mkdir(exist_ok=True)
                    if os.geteuid() == 0:
                        os.chown(folder, owner.st_uid, owner.st_gid)
                    for path, content in deleted.items():
                        path.write_bytes(content)
                        path.chmod(0o600)
                        if os.geteuid() == 0:
                            os.chown(path, owner.st_uid, owner.st_gid)
                raise

    def read_files(self, uid):
        folder = self.directory / uid
        return {section: (folder / filename).read_bytes() for section, filename in self.PAGES.items()}

    @staticmethod
    def decode(files):
        records = {section: json.loads(raw) for section, raw in files.items()}
        for value in records.values():
            if (not isinstance(value, dict) or 'updated_at' not in value
                    or (value['updated_at'] is not None and not isinstance(value['updated_at'], str))):
                raise StoreError('UID 存档格式无效。')
        matrix = records['matrix']
        periods, roster = matrix.get('periods'), matrix.get('roster')
        if not isinstance(periods, dict) or any(not re.fullmatch(r'\d+\.\d+', pid) or not isinstance(teams, list) for pid, teams in periods.items()):
            raise StoreError('matrix.periods 格式无效。')
        if not isinstance(roster, dict) or any(not re.fullmatch(r'\d+', cid) or not isinstance(build, dict) for cid, build in roster.items()):
            raise StoreError('matrix.roster 格式无效。')
        if matrix.get('rover_gender') not in ('male', 'female'):
            raise StoreError('matrix.rover_gender 必须为 male 或 female。')
        completed = records['trophies'].get('completed')
        if not isinstance(completed, dict) or any(not re.fullmatch(r'\d+', key) or not isinstance(value, bool) for key, value in completed.items()):
            raise StoreError('completed 必须为成就 ID 到布尔值的对象。')
        return records

    @contextmanager
    def transaction(self, token, uid):
        with self.users.lock:
            identities = self.users.read_identities()
            _, account = self.users.resolve(self.users.decode_identities(identities), token)
            if uid not in account['uids']:
                raise AccessDenied('无法访问该 UID。')
            try:
                before = self.read_files(uid)
                records = self.decode(before)
            except (ValueError, KeyError, TypeError, OSError) as exc:
                raise StoreError('无法读取 UID 存档，请检查 save/uids/。') from exc
            original = deepcopy(records)
            yield records
            if records != original:
                if self.users.read_identities() != identities or self.read_files(uid) != before:
                    raise StoreError('配置刚被修改，请重试；服务端未覆盖修改。')
                for section, filename in self.PAGES.items():
                    if records[section] != original[section]:
                        atomic_write(self.directory / uid / filename, records[section])
