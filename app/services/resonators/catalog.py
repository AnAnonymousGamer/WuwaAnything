"""Shared resonator records used by matrix planning and banner history."""
import json
from app.common.storage import StoreError


class ResonatorCatalog:
    def __init__(self, path):
        self.path = path

    def load(self):
        try:
            data = json.loads(self.path.read_text(encoding='utf-8'))
            resonators = data['resonators']
            if not isinstance(resonators, list):
                raise ValueError('Invalid resonator catalog')
            ids = [c['id'] for c in resonators]
            if any(not isinstance(cid, str) or not cid.isascii() or not cid.isdigit() for cid in ids) or len(set(ids)) != len(ids):
                raise ValueError('Invalid or duplicate resonator ID')
            if not all(isinstance(c['name'], str) and c['name'] for c in resonators):
                raise ValueError('Missing resonator name')
            if (any(c.get('vigor_group') == 'rover' for c in resonators)
                    and not all(isinstance(data['rover_images'][gender][kind], str)
                                for gender in ('male', 'female') for kind in ('icon', 'artwork'))):
                raise ValueError('Missing Rover images')
        except FileNotFoundError:
            return {'resonators': [], 'rover_images': {}}
        except (KeyError, ValueError, TypeError) as exc:
            raise StoreError('共鸣者资料格式无效，请检查 data/json/common/resonators.json。') from exc
        return data
