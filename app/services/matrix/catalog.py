"""Read the current matrix catalog from disk."""
import json
from app.common.storage import StoreError


class MatrixCatalog:
    def __init__(self, path, resonators):
        self.path = path
        self.resonators = resonators

    def load(self):
        common = self.resonators.load()
        try:
            data = json.loads(self.path.read_text(encoding='utf-8'))
            if not isinstance(data.get('periods'), list):
                raise ValueError('Invalid matrix catalog')
        except FileNotFoundError:
            data = {'attributes': {}, 'periods': []}
        except (ValueError, AttributeError) as exc:
            raise StoreError('矩阵资料格式无效，请检查 data/json/endstate-matrix.json。') from exc
        data['resonators'] = [
            {key: value for key, value in c.items()
             if key not in ('convene_title', 'convene_poster', 'artwork')}
            for c in common['resonators']
        ]
        data['rover_icons'] = {gender: images['icon'] for gender, images in common['rover_images'].items()}
        return data

