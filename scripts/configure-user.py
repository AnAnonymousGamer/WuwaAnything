#!/usr/bin/env python3
"""Create or update one local user save from the empty example template."""
import argparse
import json
import re
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.common.storage import atomic_write

TEMPLATE = ROOT / 'save/example/user.json'
USERS = ROOT / 'save/users'
UID_PATTERN = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
SESSION_PATTERN = re.compile(r'^[A-Za-z0-9]{40}$')


def load_template(path):
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, json.JSONDecodeError) as exc:
        raise SystemExit(f'无法读取示例存档：{exc}') from exc
    if not isinstance(value, dict):
        raise SystemExit('示例存档格式无效。')
    return value


def validate(uid, session_ids):
    if not UID_PATTERN.fullmatch(uid):
        raise SystemExit('UID 只能使用 1–64 位字母、数字、下划线或连字符。')
    if not session_ids:
        raise SystemExit('至少需要一个 session_id。')
    for session_id in session_ids:
        if not SESSION_PATTERN.fullmatch(session_id):
            raise SystemExit('session_id 必须是 40 位大小写字母和数字。')
    if len(set(session_ids)) != len(session_ids):
        raise SystemExit('session_id 不能重复。')


def configure(uid, session_ids):
    validate(uid, session_ids)
    path = USERS / uid / 'user.json'
    if path.exists():
        try:
            record = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, json.JSONDecodeError) as exc:
            raise SystemExit(f'无法读取已有存档：{exc}') from exc
        if not isinstance(record, dict) or set(record) != {'uid', 'session_ids'} or record.get('uid') != uid:
            raise SystemExit(f'{path.name} 的 UID 或格式无效。')
        existing = record.get('session_ids')
        if not isinstance(existing, list) or any(not isinstance(item, str) for item in existing):
            raise SystemExit(f'{path.name} 的 session_ids 格式无效。')
        if existing:
            validate(uid, existing)
        record['session_ids'] = list(dict.fromkeys([*existing, *session_ids]))
    else:
        record = load_template(TEMPLATE)
        if set(record) != {'uid', 'session_ids'}:
            raise SystemExit('用户示例存档只能包含 uid 和 session_ids。')
        record['uid'] = uid
        record['session_ids'] = list(dict.fromkeys(session_ids))
    for other in USERS.glob('*/user.json'):
        if other == path:
            continue
        try:
            other_record = json.loads(other.read_text(encoding='utf-8'))
            if (not isinstance(other_record, dict) or set(other_record) != {'uid', 'session_ids'}
                    or other_record['uid'] != other.parent.name or not UID_PATTERN.fullmatch(other.parent.name)):
                raise ValueError('Invalid user record')
            ids = other_record['session_ids']
            if not isinstance(ids, list) or any(not isinstance(item, str) for item in ids):
                raise ValueError('Invalid session_ids')
            if ids:
                validate(other.parent.name, ids)
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise SystemExit(f'无法读取用户配置：{other}') from exc
        if set(record['session_ids']) & set(ids):
            raise SystemExit('session_id 已绑定其他 UID。')
    missing_pages = {}
    for name in ('trophy', 'endstate-matrix'):
        page = path.with_name(name + '.json')
        if not page.exists():
            missing_pages[page] = load_template(TEMPLATE.with_name(name + '.json'))
    path.parent.mkdir(parents=True, exist_ok=True)
    for page, template in missing_pages.items():
        atomic_write(page, template)
    atomic_write(path, record)
    print(f'已写入 {path}')
    print(f'已登记 {len(record["session_ids"])} 个 session_id。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('-u', '--uid', required=True, help='用户 UID')
    parser.add_argument('-s', '--session-id', action='append', required=True,
                        help='40 位浏览器 session_id，可重复使用此选项登记多个 ID')
    args = parser.parse_args()
    configure(args.uid, args.session_id)
