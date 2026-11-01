import json
from app.common.storage import StoreError

class Catalog:
    def __init__(self, path):
        self.path = path

    def load(self):
        try:
            data = json.loads(self.path.read_text(encoding='utf-8'))
            raw = data['languages']['zh']
            if not isinstance(raw['trophy'], dict) or not isinstance(raw['category'], dict):
                raise ValueError('Invalid trophy catalog')
        except FileNotFoundError:
            return {'languages': {'zh': {'category': {}, 'trophy': {}, 'group': []}}}
        except (ValueError, KeyError, TypeError) as exc:
            raise StoreError('成就数据格式无效，请检查 data/json/trophy.json。') from exc
        return data

    def rules(self):
        raw = self.load()['languages']['zh']
        peers = {}
        for group in raw.get('group', []):
            ids = [str(a) for a in group]
            for aid in ids:
                peers[aid] = ids
        return raw['trophy'], peers

    def normalize(self, completed):
        # Preserve unknown/retired IDs so a catalog update never erases history.
        result = {str(k): True for k, v in completed.items() if v is True}
        _, peers = self.rules()
        for aid in sorted(list(result)):
            if aid not in result:
                continue
            for other in peers.get(aid, []):
                if other != aid:
                    result.pop(other, None)
        return result
