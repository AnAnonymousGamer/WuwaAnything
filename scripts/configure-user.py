#!/usr/bin/env python3
"""配置本地账号；新账号默认密码为用户名，已有账号不指定密码则保留。"""
import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.common.config import USERNAME
from app.common.storage import StoreError, atomic_write
from app.services.access.passwords import hash_password
from app.services.users.store import UserStore

USERS = ROOT / 'save/users'


def configure(username, password=None):
    if not isinstance(username, str) or not USERNAME.fullmatch(username):
        raise SystemExit('用户名只能使用 1–64 位字母、数字、下划线或连字符。')
    path = USERS / (username + '.json')
    try:
        if path.exists():
            record = UserStore.decode_identities({path: path.read_bytes()})[username]
            if password is None:
                print(f'账号 {username} 已存在，密码和 UID 关联保持不变。')
                return
        else:
            record = {'username': username, 'password': '', 'cookies': [], 'uids': []}
        record['password'] = hash_password(username if password is None else password)
        record['cookies'] = []
    except (StoreError, OSError, ValueError, TypeError) as exc:
        raise SystemExit(f'无法配置账号：{exc}') from exc
    USERS.mkdir(parents=True, exist_ok=True)
    atomic_write(path, record)
    print(f'已配置账号 {username}。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('-u', '--username', required=True, help='用户名')
    parser.add_argument('-p', '--password', help='登录密码；省略时新账号使用用户名，已有账号保留原密码')
    args = parser.parse_args()
    configure(args.username, args.password)
