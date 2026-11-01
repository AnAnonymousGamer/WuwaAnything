from copy import deepcopy
from app.common.storage import StoreError, revision, now


class RosterConflict(Exception):
    pass


def default_build(character):
    build = {'owned': True, 'level': 90, 'resonance_chain': 6 if character['rarity'] == 4 else 0}
    if character['limited']:
        build['weapon_rank'] = 1
    return build


def validate_build(build, character):
    if not isinstance(build, dict) or set(build) != set(default_build(character)):
        raise ValueError('共鸣者设置字段无效，非限定共鸣者不能设置武器阶数。')
    if not isinstance(build['owned'], bool) or type(build['resonance_chain']) is not int or not 0 <= build['resonance_chain'] <= 6:
        raise ValueError('持有状态必须为布尔值，共鸣链数必须为 0–6 的整数。')
    if type(build['level']) is not int or not 1 <= build['level'] <= 90:
        raise ValueError('等级必须为 1–90 的整数。')
    if character['limited'] and (type(build['weapon_rank']) is not int or not 1 <= build['weapon_rank'] <= 5):
        raise ValueError('武器阶数必须为 1–5 的整数。')
    return deepcopy(build)


def resolve_roster(stored, resonators):
    try:
        return {c['id']: validate_build(stored[c['id']], c) if c['id'] in stored else default_build(c) for c in resonators}
    except ValueError as exc:
        raise StoreError('共鸣者存档格式无效，请检查 matrix.roster。') from exc


def roster_revision(roster):
    return revision({'roster': roster})


class MatrixRoster:
    def __init__(self, users, catalog):
        self.users, self.catalog = users, catalog

    def update_rover_gender(self, sid, payload):
        if (not isinstance(payload, dict) or set(payload) != {'rover_gender'}
                or payload['rover_gender'] not in ('male', 'female')):
            raise ValueError('请选择男或女漂泊者。')
        with self.users.transaction() as records:
            _, record = self.users.resolve(records, sid)
            matrix = record['matrix']
            if matrix['rover_gender'] != payload['rover_gender']:
                matrix['rover_gender'] = payload['rover_gender']
                matrix['updated_at'] = now()

    def update(self, sid, payload):
        resonators = {c['id']: c for c in self.catalog.load()['resonators']}
        if not isinstance(payload, dict) or set(payload) != {'changes', 'revision'}:
            raise ValueError('共鸣者设置格式无效。')
        changes = payload['changes']
        if not isinstance(changes, dict) or any(cid not in resonators for cid in changes):
            raise ValueError('共鸣者设置包含未知 ID。')
        if not isinstance(payload['revision'], str) or len(payload['revision']) != 64:
            raise ValueError('缺少共鸣者设置版本。')
        changes = {cid: validate_build(build, resonators[cid]) for cid, build in changes.items()}
        with self.users.transaction() as records:
            _, record = self.users.resolve(records, sid)
            matrix = record['matrix']
            current = resolve_roster(matrix['roster'], resonators.values())
            changed = {cid: build for cid, build in changes.items() if build != current[cid]}
            if changed:
                if payload['revision'] != roster_revision(current):
                    raise RosterConflict('共鸣者设置已在其他页面或设备修改，请关闭后重新编辑。')
                matrix['roster'].update(changed)
                matrix['updated_at'] = now()
