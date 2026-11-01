import json
import re
import hashlib
from app.common.storage import StoreError


class DataVersion:
    """Read each catalog's game version and calculate its own JSON revision."""

    DEPENDENCIES = {
        'trophy': ('trophy.json',),
        'endstate-matrix': ('endstate-matrix.json', 'common/resonators.json'),
        'resonator-convene': ('resonator-convene.json', 'common/resonators.json'),
    }

    def __init__(self, path):
        self.path = path
        self.json_dir = path.parent.parent

    def metadata(self, catalog=None, prefix=''):
        digest = hashlib.sha256()
        version = self.load()[catalog] if catalog else ''
        for relative in self.DEPENDENCIES[catalog] if catalog else ():
            try:
                body = (self.json_dir / relative).read_bytes()
            except FileNotFoundError:
                continue
            digest.update(relative.encode() + b'\0' + body + b'\0')
        return {prefix + 'version': version, prefix + 'revision': digest.hexdigest()}

    def load(self):
        try:
            body = self.path.read_text(encoding='utf-8')
        except FileNotFoundError:
            return dict.fromkeys(self.DEPENDENCIES, '')
        try:
            value = json.loads(body)
            if (not isinstance(value, dict) or set(value) != set(self.DEPENDENCIES)
                    or any(not isinstance(version, str) or not re.fullmatch(r'(?:\d+\.\d+)?', version)
                           for version in value.values())):
                raise ValueError('Invalid catalog versions')
        except (ValueError, KeyError, TypeError) as exc:
            raise StoreError('资料版本格式无效，请检查 data/json/common/version.json。') from exc
        return value
