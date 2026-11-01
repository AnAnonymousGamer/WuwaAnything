from app.common.storage import now


class TrophyProgress:
    def __init__(self, users, catalog):
        self.users, self.catalog = users, catalog

    @staticmethod
    def view(sid, uid, progress):
        return {'session_id': sid, 'uid': uid, 'completed': progress['completed'].copy(),
                'updated_at': progress['updated_at']}

    def session(self, sid):
        with self.users.transaction() as records:
            uid, record = self.users.resolve(records, sid)
            progress = record['trophies']
            normalized = self.catalog.normalize(progress['completed'])
            if normalized != progress['completed']:
                progress.update(completed=normalized, updated_at=now())
            return self.view(sid, uid, progress)

    def update(self, sid, payload):
        if not isinstance(payload, dict) or not isinstance(payload.get('changes'), dict) or len(payload['changes']) > 5000:
            raise ValueError('changes 必须是成就 ID 与布尔值的对象。')
        changes = payload['changes']
        known, peers = self.catalog.rules()
        if any(k not in known or not isinstance(v, bool) for k, v in changes.items()):
            raise ValueError('包含未知成就 ID 或非布尔值。')
        with self.users.transaction() as records:
            uid, record = self.users.resolve(records, sid)
            progress = record['trophies']
            state = self.catalog.normalize(progress['completed'])
            for aid, done in changes.items():
                if done:
                    for other in peers.get(aid, []):
                        state.pop(other, None)
                    state[aid] = True
                else:
                    state.pop(aid, None)
            if state != progress['completed']:
                progress.update(completed=state, updated_at=now())
            return self.view(sid, uid, progress)
