import json
from app.common.storage import StoreError


class ConveneCatalog:
    """Read the current convene and resonator records from disk."""

    def __init__(self, path, resonators):
        self.path = path
        self.resonators = resonators

    def load(self):
        common = self.resonators.load()
        try:
            body = self.path.read_text(encoding='utf-8')
        except FileNotFoundError:
            body = '{"versions":[]}'
        try:
            data = json.loads(body)
            if not isinstance(data.get('versions'), list):
                raise ValueError('Invalid banner catalog')
            if not common['resonators']:
                data['versions'] = []
            ids = {cid for period in data['versions'] for banner in period['banners']
                   for cid in banner['resonator_ids']}
            if not ids.issubset({c['id'] for c in common['resonators']}):
                raise ValueError('Unknown banner resonator')
            data['resonators'] = [
                {'id': c['id'], 'name': c['name'], 'title': c['convene_title'],
                 'poster': c['convene_poster'], 'artwork': c['artwork']}
                for c in common['resonators'] if c['id'] in ids
            ]
        except (KeyError, ValueError, TypeError, AttributeError) as exc:
            raise StoreError('唤取资料格式无效，请检查 data/json/resonator-convene.json 和 data/json/common/resonators.json。') from exc
        return data
