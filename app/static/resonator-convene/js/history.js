(() => {
  'use strict';

  const dayLength = 86400000;
  const dateNumber = value => Date.parse(value + 'T00:00:00+08:00');
  const today = (now = Date.now()) => new Date(now + 8 * 3600000).toISOString().slice(0, 10);

  function compareVersions(a, b) {
    const aa = a.split('.').map(Number), bb = b.split('.').map(Number);
    return (bb[0] - aa[0]) || (bb[1] - aa[1]);
  }

  function prepare(catalog) {
    const resonators = new Map(catalog.resonators.map(character => [character.id, character]));
    const history = new Map(catalog.resonators.map(character => [character.id, []]));
    const versions = [...catalog.versions].sort((a, b) => compareVersions(a.version, b.version));
    for (const version of versions) {
      for (const banner of version.banners) {
        for (const id of banner.resonator_ids) {
          history.get(id).push({...banner, version: version.version});
        }
      }
    }
    for (const entries of history.values()) {
      entries.sort((a, b) => a.start_date.localeCompare(b.start_date));
      entries.forEach((entry, index) => { entry.ordinal = index + 1; });
      entries.reverse();
    }
    return {resonators, history, versions};
  }

  function status(banner, day = today()) {
    if (day < banner.start_date) return '即将开启';
    if (day <= banner.end_date) return 'UP 中';
    return '已结束';
  }

  function bannerLabel(banner, history) {
    if (banner.label !== '角色活动唤取') return banner.label;
    const allReruns = banner.resonator_ids.length > 0 && banner.resonator_ids.every(id =>
      history.get(id).some(entry => entry.start_date < banner.start_date));
    return allReruns ? '复刻唤取' : banner.label;
  }

  function interval(entries, day = today()) {
    const latest = entries.find(entry => entry.start_date <= day);
    if (!latest) return {days: null, label: '尚未开启', latest: null};
    if (latest.end_date >= day) return {days: 0, label: 'UP 中', latest};
    const days = Math.round((dateNumber(day) - dateNumber(latest.end_date)) / dayLength);
    return {days, label: `距上次 UP 结束 ${days} 天`, latest};
  }

  window.BannerModel = {prepare, status, bannerLabel, interval, today};
})();
