#!/usr/bin/env python3
"""Sync trophies from the latest official release. Requires Python 3.10+, curl and ImageMagick (magick)."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.services.data.version import DataVersion
from app.common.storage import StoreError

STATIC = 'https://static.nanoka.cc'
REWARD = 'UIResources/Common/Image/IconA/T_IconA_zcpq_UI.webp'
NAV_ICONS = {'SP_FuncIconAchievement': 'trophies', 'SP_FuncIconActivity': 'endstate-matrix'}
UNNAMED_SERIES = {
    'SP_IconRogueChallenge': 'Illusive Echo Challenges',
    'SP_IconRogueUnlock': 'Resonator Completion',
    'SP_IconRogueRoleComplete': 'Thought Evolution',
}
UNRELEASED_MARKER = '敬请期待'

# Official MultiText labels from the installed 3.7.17 game client.
OFFICIAL_NAMES = {
    '索拉漫行': 'Exploration',
    '索拉的大地·瑝珑': 'Exploration: Huanglong',
    '瑝珑的足迹·一': 'Footprints in Huanglong I',
    '瑝珑的足迹·二': 'Footprints in Huanglong II',
    '荒野的呼唤': 'Wilderness Calls',
    '黑海岸的足迹·一': 'Footprints on the Shores I',
    '索拉的大地·黎那汐塔': 'Exploration: Rinascita',
    '黎那汐塔的足迹·一': 'Footprints in Rinascita I',
    '黎那汐塔的足迹·二': 'Footprints in Rinascita II',
    '黎那汐塔的足迹·三': 'Footprints in Rinascita III',
    '索拉的大地·拉海洛': 'Exploration: Lahai-Roi',
    '拉海洛的足迹·一': 'Footprints in Lahai-Roi I',
    '索拉的大地·罗伊冰原': 'Exploration: Roya Frostlands',
    '索拉的大地·黯原': 'Exploration: Dimmr Plains',
    '瑝珑的足迹·三': 'Footprints in Huanglong III',
    '瑝珑的足迹·四': 'Footprints in Huanglong IV',
    '长路留迹': 'Journey',
    '漂泊之旅·一': "Rover's Journey I",
    '与你的印迹': 'Moments with You',
    '世间百态·一': 'World in All Its Variety I',
    '漂泊之旅·二': "Rover's Journey II",
    '漂泊之旅·三': "Rover's Journey III",
    '世间百态·二': 'World in All Its Variety II',
    '铿锵刃鸣': 'Battles',
    '战斗的记忆': 'Battle Memories',
    '战斗的技巧·一': 'Battle Skills I',
    '战斗的技巧·二': 'Battle Skills II',
    '意外体验': 'Unexpected Experience',
    '来自深塔·一': 'From the Abyssal Tower I',
    '战斗的技巧·三': 'Battle Skills III',
    '战斗的技巧·四': 'Battle Skills IV',
    '来自深塔·二': 'From the Abyssal Tower II',
    '战斗的回响': 'Resonance of Battle',
    '战斗的技巧·五': 'Battle Skills V',
    '来自深塔·三': 'From the Abyssal Tower III',
    '诸音声轨': 'Voices',
    '成长之路': 'Path of Growth',
    '声骸数据': 'Echo Collection',
    '潮汐万象': 'Tidal Scenes',
    '别域的友谊': 'Cross-Realm Ties',
    '他域交集': 'Friends',
    '异常调查': 'Anomaly Investigation',
}



def download(url):
    # -q ignores ~/.curlrc; --proxy and --noproxy override all proxy settings.
    result = subprocess.run(['curl', '-q', '--proxy', '', '--noproxy', '*',
        '--fail', '--silent', '--show-error', '--location', '--proto', '=https',
        '--proto-redir', '=https', '--connect-timeout', '15', '--max-time', '90',
        '--retry', '2', url], capture_output=True, check=True)
    return result.stdout


def write_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix='.' + path.stem + '.', suffix=path.suffix, dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(name, 0o644)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def validate(raw):
    if not isinstance(raw.get('category'), dict) or not isinstance(raw.get('trophy'), dict) or not raw['trophy']:
        raise ValueError('Invalid or empty trophy data; existing files were not replaced.')
    groups = {str(g) for c in raw['category'].values() for g in c['group']}
    for aid, a in raw['trophy'].items():
        if not aid.isdigit() or str(a['group']) not in groups or not isinstance(a.get('desc'), str):
            raise ValueError(f'Invalid trophy {aid}')
    for group in raw.get('group', []):
        if not isinstance(group, list) or any(str(a) not in raw['trophy'] for a in group):
            raise ValueError('Invalid mutually exclusive group')


def _contains_marker(value):
    if isinstance(value, str):
        return UNRELEASED_MARKER in value
    if isinstance(value, dict):
        return any(_contains_marker(item) for item in value.values())
    if isinstance(value, list):
        return any(_contains_marker(item) for item in value)
    return False


def remove_unreleased(raw):
    """Remove unreleased trophy entries and repair related indexes in-place."""
    trophies = raw['trophy']
    removed = {str(aid) for aid, entry in trophies.items() if _contains_marker(entry)}
    if not removed:
        return 0

    raw['trophy'] = {
        str(aid): entry for aid, entry in trophies.items() if str(aid) not in removed
    }
    for category_id, category in list(raw.get('category', {}).items()):
        groups = category.get('group', {})
        category['group'] = {
            str(group_id): group for group_id, group in groups.items()
            if any(str(entry.get('group')) == str(group_id)
                   for entry in raw['trophy'].values())
        }
        if not category['group']:
            raw['category'].pop(category_id, None)
    raw['group'] = [
        [str(aid) for aid in group
         if str(aid) in raw['trophy']]
        for group in raw.get('group', [])
    ]
    raw['group'] = [group for group in raw['group'] if len(group) > 1]
    return len(removed)


def asset_path(value):
    if value.startswith('/Game/Aki/UI/'):
        return value.removeprefix('/Game/Aki/UI/').split('.')[0] + '.webp'
    raise ValueError(f'Unexpected asset path: {value}')


def local_asset_paths(raw):
    """Use names checked against the installed game; keep catalog text Chinese."""
    paths = {REWARD: 'rewards/astrite.png'}
    series = {}

    def filename(label):
        label = unicodedata.normalize('NFKD', label)
        label = ''.join(char for char in label if not unicodedata.combining(char))
        label = re.sub(r'\s+[IVXLCDM]+$', '', label).replace("'", '').replace('’', '')
        if not label.isascii():
            raise ValueError('Missing English image name: ' + label)
        label = re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-')
        if not label or len(label + '.png') > 240:
            raise ValueError('Invalid image name: ' + label)
        return label + '.png'

    for category_id, category in raw['category'].items():
        if category.get('icon'):
            relative = asset_path(category['icon'])
            paths.setdefault(relative, 'trophy/categories/' + filename(OFFICIAL_NAMES[category['name']]))
        for group_id, group in category['group'].items():
            if group.get('icon'):
                relative = asset_path(group['icon'])
                series.setdefault(relative, [])
                label = OFFICIAL_NAMES.get(group.get('name'))
                if label:
                    series[relative].append(label)
    for relative, names in series.items():
        label = names[0] if names else UNNAMED_SERIES.get(Path(relative).stem)
        if not label:
            raise ValueError('Missing trophy series name for ' + relative)
        paths.setdefault(relative, 'trophy/series/' + filename(label))
    for name, label in NAV_ICONS.items():
        paths['UIResources/UiFunc/Atlas/' + name + '.webp'] = 'navigation/' + label + '.png'
    if len(set(paths.values())) != len(paths):
        raise ValueError('Different trophy images have the same local name.')
    return paths


def png_image(content):
    result = subprocess.run(['magick', 'webp:-', '-define',
                             'png:exclude-chunk=date,time', 'png:-'],
                            input=content, capture_output=True, check=True)
    if not result.stdout.startswith(b'\x89PNG\r\n\x1a\n'):
        raise ValueError('Image conversion did not produce PNG data.')
    return result.stdout


def sync(args):
    version_path = args.output.parent / 'common/version.json'
    manifest = json.loads(download(STATIC + '/manifest.json'))['ww']
    version = manifest['live']
    if not isinstance(version, str) or not re.fullmatch(r'[0-9]+\.[0-9]+', version):
        raise ValueError('Invalid official release version; expected x.x.')
    print(f'Downloading {version}/zh trophies…', flush=True)
    raw = json.loads(download(f'{STATIC}/ww/{version}/zh/achievement/achievement.json'))
    raw['trophy'] = raw.pop('achievement')
    removed = remove_unreleased(raw)
    validate(raw)
    assets = local_asset_paths(raw)
    data_images = args.output.parent.parent / 'images'
    web_assets = ROOT / 'app/static/assets'
    for n, relative in enumerate(sorted(assets), 1):
        local_path = assets[relative]
        dest = (data_images if local_path.startswith('trophy/') else web_assets) / local_path
        if not dest.exists() or args.refresh_assets:
            content = download(f'{STATIC}/assets/ww/{relative}')
            if content[:4] != b'RIFF' or content[8:12] != b'WEBP':
                raise ValueError('Invalid image: ' + relative)
            write_atomic(dest, png_image(content))
        print(f'Assets {n}/{len(assets)}', end='\r', flush=True)
    # Store local image paths directly, without a second asset lookup table.
    asset_map = {p: '/images/' + local_path for p, local_path in assets.items()
                 if local_path.startswith('trophy/')}
    for category in raw['category'].values():
        category.pop('image', None)
        for entry in (category, *category['group'].values()):
            if entry.get('icon'):
                entry['icon'] = asset_map[asset_path(entry['icon'])]
    result = {'languages': {'zh': raw}}
    old = json.loads(args.output.read_text()) if args.output.exists() else {}
    old_ids = set(old.get('languages', {}).get('zh', {}).get('trophy', {}))
    new_ids = set(raw['trophy'])
    current = json.loads(download(STATIC + '/manifest.json'))['ww']
    if current['live'] != version:
        raise ValueError('Official release changed during download; retry for a consistent snapshot.')
    version_data = DataVersion(version_path).load()
    version_data['trophy'] = version
    if old != result:
        encoded = (json.dumps(result, ensure_ascii=False, indent=2) + '\n').encode()
        write_atomic(args.output, encoded)
    if not version_path.exists() or json.loads(version_path.read_text()) != version_data:
        write_atomic(version_path, (json.dumps(version_data, indent=2) + '\n').encode())
    if old == result:
        print('\nAlready current; trophy.json was not rewritten.')
        return
    print(f'\nSaved {len(new_ids)} Chinese records to {args.output}')
    if removed:
        print(f'Removed {removed} unreleased records marked “{UNRELEASED_MARKER}”.')
    print(f'Added {len(new_ids-old_ids)}, removed {len(old_ids-new_ids)}. User progress was not touched.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'data/json/trophy.json',
                        help='Output JSON path; data images use the sibling images directory of its parent directory')
    parser.add_argument('--refresh-assets', action='store_true')
    parser.add_argument('--watch', action='store_true', help='Keep checking and updating without Docker')
    parser.add_argument('--interval', type=int, default=3600, help='Watch interval in seconds (minimum 60; default 3600)')
    args = parser.parse_args()
    if args.interval < 60:
        parser.error('--interval must be at least 60 seconds')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    try:
        while True:
            try:
                sync(args)
            except (ValueError, KeyError, OSError, StoreError, subprocess.CalledProcessError) as exc:
                print(f'Sync failed; existing catalog and saves retained: {exc}', file=sys.stderr, flush=True)
                if not args.watch:
                    sys.exit(1)
            if not args.watch:
                break
            print(f'Next check in {args.interval} seconds. Ctrl+C to stop.', flush=True)
            time.sleep(args.interval)
    except KeyboardInterrupt:
        print('\nStopped.')
