from copy import deepcopy
import re
from app.common.storage import revision, now
from app.services.matrix.roster import resolve_roster, roster_revision


class PlanConflict(Exception):
    pass


def validate_teams(teams, period, resonators, roster):
    if not isinstance(teams, list) or len(teams) > 200:
        raise ValueError('每期最多保存 200 支队伍。')
    version = tuple(map(int, period['version'].split('.')))
    available = {c['id']: c for c in resonators
                 if tuple(map(int, c['available_since'].split('.'))) <= version}
    power_circuits = {c['id'] for c in period['power_circuits']}
    ids, usage, result = set(), {}, []
    for team in teams:
        if not isinstance(team, dict) or set(team) != {'id', 'name', 'members', 'power_circuit', 'note'}:
            raise ValueError('队伍记录格式无效。')
        for key, limit in (('id', 100), ('name', 40), ('note', 500)):
            if not isinstance(team[key], str) or len(team[key]) > limit or (key != 'note' and not team[key]):
                raise ValueError('队伍 ID、名称或备注无效。')
        if team['id'] in ids:
            raise ValueError('队伍 ID 重复。')
        ids.add(team['id'])
        members = team['members']
        if not isinstance(members, list) or len(members) != 3 or any(not isinstance(cid, str) or cid not in available for cid in members):
            raise ValueError('每队必须选择三名本版本已开放的共鸣者。')
        picked = [available[cid] for cid in members]
        groups = [c.get('vigor_group') or c['id'] for c in picked]
        if len(set(groups)) != 3:
            raise ValueError('同队共鸣者不能重复，漂泊者不同属性不能同时入队。')
        if not isinstance(team['power_circuit'], str) or team['power_circuit'] not in power_circuits:
            raise ValueError('请选择本期的增幅回路。')
        if any(not roster[cid]['owned'] for cid in members):
            raise ValueError('队伍包含未持有的共鸣者，请编辑调整。')
        for group, character in zip(groups, picked):
            usage[group] = usage.get(group, 0) + 1
            capacity = character['base_vigor'] + period['vigor_bonus'].get(character['id'], 0)
            if usage[group] > capacity:
                raise ValueError(character['name'] + '体力不足。')
        result.append(deepcopy(team))
    return result


class MatrixPlans:
    def __init__(self, users, catalog):
        self.users, self.catalog = users, catalog

    @staticmethod
    def revision(teams):
        return revision({'teams': teams})

    def view(self, sid, uid, matrix, periods, resonators):
        roster = resolve_roster(matrix['roster'], resonators)
        return {'session_id': sid, 'uid': uid, 'updated_at': matrix['updated_at'],
                'rover_gender': matrix['rover_gender'],
                'roster': roster, 'roster_revision': roster_revision(roster),
                'plans': {'schema_version': 1, 'periods': deepcopy(matrix['periods'])},
                'revisions': {pid: self.revision(matrix['periods'].get(pid, [])) for pid in periods}}

    def load(self, sid):
        data = self.catalog.load()
        periods = {p['version']: p for p in data['periods']}
        with self.users.transaction() as records:
            uid, record = self.users.resolve(records, sid)
            return self.view(sid, uid, record['matrix'], periods, data['resonators'])

    def update(self, sid, payload):
        data = self.catalog.load()
        periods = {p['version']: p for p in data['periods']}
        if not isinstance(payload, dict) or set(payload) != {'periods', 'revisions'}:
            raise ValueError('配队变更格式无效。')
        changes, revisions = payload['periods'], payload['revisions']
        if not isinstance(changes, dict) or not changes or not isinstance(revisions, dict) or set(changes) != set(revisions):
            raise ValueError('缺少期数或配队版本。')
        if any(pid not in periods or not isinstance(revisions[pid], str) or not re.fullmatch(r'[a-f0-9]{64}', revisions[pid]) for pid in changes):
            raise ValueError('期数或配队版本无效。')
        with self.users.transaction() as records:
            uid, record = self.users.resolve(records, sid)
            matrix = record['matrix']
            roster = resolve_roster(matrix['roster'], data['resonators'])
            changes = {pid: validate_teams(teams, periods[pid], data['resonators'], roster) for pid, teams in changes.items()}
            for pid, teams in changes.items():
                current = matrix['periods'].get(pid, [])
                if teams != current and revisions[pid] != self.revision(current):
                    raise PlanConflict('本期配队已被其他设备修改，请重新查看后再保存。')
            changed = {pid: teams for pid, teams in changes.items() if teams != matrix['periods'].get(pid, [])}
            if changed:
                matrix['periods'].update(changed)
                matrix['updated_at'] = now()
            return self.view(sid, uid, matrix, periods, data['resonators'])
