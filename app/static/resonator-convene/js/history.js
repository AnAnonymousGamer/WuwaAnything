(() => {
  'use strict';

  const dayLength = 86400000;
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
      entries.sort((a, b) => compareVersions(b.version, a.version)
        || (a.start_date || '9999').localeCompare(b.start_date || '9999'));
      entries.forEach((entry, index) => { entry.ordinal = index + 1; });
      entries.reverse();
    }
    return {resonators, history, versions};
  }

  function status(banner, now = Date.now()) {
    if (!banner.start_date || now < Date.parse(banner.start_date)) return '即将开启';
    if (!banner.end_date || now < Date.parse(banner.end_date) + 1000) return 'UP 中';
    return '已结束';
  }

  function dateRange(banner) {
    const format = value => value
      ? new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ').replaceAll('-', '.')
      : '';
    const start = format(banner.start_date);
    const end = format(banner.end_date);
    if (start && end) return `${start} — ${end}`;
    return start ? `${start} 起` : end ? `截至 ${end}` : '';
  }

  function bannerLabel(banner, history) {
    if (banner.label !== '角色活动唤取') return banner.label;
    const allReruns = banner.resonator_ids.length > 0 && banner.resonator_ids.every(id =>
      history.get(id).some(entry => entry.start_date < banner.start_date));
    return allReruns ? '复刻唤取' : banner.label;
  }

  function interval(entries, now = Date.now()) {
    const latest = entries.find(entry => entry.start_date && Date.parse(entry.start_date) <= now);
    if (!latest) return {days: null, active: false, label: '尚未开启', latest: null};
    if (status(latest, now) === 'UP 中') return {days: 0, active: true, label: 'UP 中', latest};
    const days = Math.floor((now - Date.parse(latest.end_date) - 1000) / dayLength);
    return {days, active: false, label: days ? `${days} 天前结束` : '结束不足 1 天', latest};
  }

  function upCount(entries, now = Date.now()) {
    return entries.filter(entry => entry.start_date && Date.parse(entry.start_date) <= now).length;
  }

  function nextChange(versions, now = Date.now()) {
    let next = now + dayLength;
    for (const version of versions) {
      for (const banner of version.banners) {
        const start = Date.parse(banner.start_date);
        const end = Date.parse(banner.end_date) + 1000;
        if (start > now) next = Math.min(next, start);
        if (end > now) next = Math.min(next, end);
        else if (Number.isFinite(end)) {
          next = Math.min(next, end + (Math.floor((now - end) / dayLength) + 1) * dayLength);
        }
      }
    }
    return next;
  }

  window.BannerModel = {prepare, status, dateRange, bannerLabel, interval, upCount, nextChange, today};
})();
