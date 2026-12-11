(() => {
  'use strict';
  const M = window.BannerModel;
  const $ = id => document.getElementById(id);
  const content = $('banner-content');
  const dialog = $('history-dialog');
  const chartDialog = $('interval-chart-dialog');
  const settingsRoot = $('convene-settings');
  const settingsButton = $('open-settings');
  const settingsPanel = $('settings-panel');
  const displaySelect = new LocalSelect($('display-mode'), '展示方式');
  displaySelect.setOptions([{value: 'convene', label: '唤取活动'}, {value: 'artwork', label: '立绘'}]);
  const versionFilter = new LocalSelect($('version-filter'), '选择版本');
  const DISPLAY_MODE_KEY = 'wuwa.resonator-convene.display-mode';
  const view = location.pathname.split('/').pop();
  const countRanking = view === 'up-count';
  const viewTitle = {'history': '卡池版本记录', 'countdown': '卡池倒计时', 'up-count': 'UP 次数排行'}[view];
  document.title = `${viewTitle} · 鸣潮`;
  $('interval-chart-title').textContent = viewTitle;
  $('open-interval-chart').setAttribute('aria-label', `${viewTitle}图表`);
  let model, catalogVersion, catalogRevision, renderedAt, displayMode = 'convene';
  let eventSource, catalogRequest, clockTimer, nextUpdate;
  let settingsPinned = false, restoringSettingsFocus = false;
  let rankingOrder = 'desc';
  let exportingChart = false;

  function readDisplayMode() {
    try { return localStorage.getItem(DISPLAY_MODE_KEY) === 'artwork' ? 'artwork' : 'convene'; }
    catch { return 'convene'; }
  }

  function applyDisplayMode(mode) {
    const changed = mode !== displayMode;
    displayMode = mode;
    displaySelect.value = mode;
    if (changed) render();
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function matches(character) {
    const query = $('banner-search').value.trim().toLocaleLowerCase();
    return (character.name + character.title).toLocaleLowerCase().includes(query);
  }

  function appendImage(parent, src, className, alt) {
    if (!src) return;
    const image = node('img', className);
    image.alt = alt;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', () => image.remove(), {once: true});
    image.src = src;
    parent.append(image);
  }

  function card(character, banner, version) {
    const button = node('button', 'resonator-banner');
    button.type = 'button';
    button.dataset.character = character.id;
    const information = node('div', 'banner-info');
    information.append(node('h3', '', character.name));
    const entries = model.history.get(character.id);
    const upCount = banner ? entries.find(entry => entry.version === version
      && entry.label === banner.label && entry.start_date === banner.start_date).ordinal : M.upCount(entries, renderedAt);
    const countLabel = banner ? `第 ${upCount} 次 UP` : `累计 UP ${upCount} 次`;
    const badge = node('span', 'up-count', String(upCount));
    button.setAttribute('aria-label', `${character.name}，${countLabel}，查看唤取记录`);
    if (banner) {
      if (M.status(banner, renderedAt) === 'UP 中') button.append(node('span', 'live-badge', 'UP 中'));
    } else {
      const summary = M.interval(entries, renderedAt);
      information.append(node('p', summary.active ? 'interval-summary active' : 'interval-summary',
        summary.latest ? `最近 UP ${summary.latest.version} ${M.bannerLabel(summary.latest, model.history)} · ${summary.label}` : summary.label));
    }
    const poster = displayMode === 'convene';
    appendImage(button, poster ? character.poster : character.artwork, 'banner-art',
      poster && character.title ? `${character.name} · ${character.title}` : character.name);
    button.append(information, badge);
    return button;
  }

  function renderHistory() {
    const fragment = document.createDocumentFragment();
    let count = 0;
    for (const version of model.versions) {
      if (versionFilter.value && version.version !== versionFilter.value) continue;
      const section = node('section', 'version-section');
      section.dataset.version = version.version;
      const heading = node('header', 'version-heading');
      heading.append(node('h2', '', version.version), node('p', '', version.title));
      const phases = node('div', 'phase-grid');
      const largePool = banner => banner.resonator_ids.length > 3;
      const banners = [...version.banners].sort((a, b) =>
        Number(largePool(a)) - Number(largePool(b))
        || (b.start_date || '9999').localeCompare(a.start_date || '9999'));
      for (const banner of banners) {
        const resonators = banner.resonator_ids.map(id => model.resonators.get(id)).filter(matches);
        if (!resonators.length) continue;
        const phase = node('section', 'banner-phase');
        phase.dataset.count = resonators.length;
        if (largePool(banner)) phase.classList.add('banner-phase--wide');
        const title = node('header', 'phase-heading');
        title.append(node('h3', '', M.bannerLabel(banner, model.history)));
        const dates = M.dateRange(banner);
        if (dates) title.append(node('p', 'banner-dates', dates));
        const cards = node('div', 'banner-grid');
        cards.append(...resonators.map(character => card(character, banner, version.version)));
        phase.append(title, cards);
        phases.append(phase);
        count += resonators.length;
      }
      if (phases.children.length) {
        section.append(heading, phases);
        fragment.append(section);
      }
    }
    content.replaceChildren(fragment);
    requestAnimationFrame(layoutHistory);
    $('empty').hidden = !model.versions.length || count > 0;
  }

  function layoutHistory() {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    for (const grid of content.querySelectorAll('.phase-grid')) {
      const style = getComputedStyle(grid);
      const gap = parseFloat(style.columnGap);
      const minimum = parseFloat(style.getPropertyValue('--card-min')) * rem;
      const limit = Number(style.getPropertyValue('--card-limit'));
      const columns = Math.max(1, Math.min(limit, Math.floor((grid.getBoundingClientRect().width + gap) / (minimum + gap))));
      for (const phase of grid.querySelectorAll('.banner-phase:not(.banner-phase--wide)')) {
        const span = Math.min(Number(phase.dataset.count), columns);
        phase.style.gridColumn = `span ${span}`;
        phase.style.setProperty('--phase-columns', span);
      }
    }
  }
  new ResizeObserver(layoutHistory).observe(content);

  function rankingRows() {
    const resonators = [...model.resonators.values()].filter(matches).map(character => {
      const entries = model.history.get(character.id);
      if (countRanking) {
        const value = M.upCount(entries, renderedAt);
        return {character, value, label: `${value} 次`, active: false};
      }
      const {days, active} = M.interval(entries, renderedAt);
      const label = days === null ? '尚未开启' : active ? 'UP 中' : days === 0 ? '不足 1 天' : `${days} 天`;
      return {character, value: days, label, active};
    });
    resonators.sort((a, b) => Number(a.value === null) - Number(b.value === null)
      || (rankingOrder === 'asc' ? 1 : -1) * ((a.value ?? 0) - (b.value ?? 0))
      || a.character.name.localeCompare(b.character.name, 'zh-CN'));
    return resonators;
  }

  function renderRanking() {
    const resonators = rankingRows();
    const rankWidth = String(resonators.length).length;
    const grid = node('div', 'interval-grid');
    grid.append(...resonators.map(({character}, index) => {
      const item = card(character);
      item.append(node('span', 'interval-rank', `No. ${String(index + 1).padStart(rankWidth, '0')}`));
      return item;
    }));
    content.replaceChildren(grid);
    $('empty').hidden = !model.resonators.size || resonators.length > 0;
  }

  function renderRankingChart() {
    const rows = rankingRows();
    const maxValue = Math.max(1, ...rows.map(row => row.value ?? 0));
    const fragment = document.createDocumentFragment();
    for (const {character, value, label, active} of rows) {
      const row = node('li', 'interval-chart-row');
      const resonator = node('div', 'interval-chart-resonator');
      appendImage(resonator, character.artwork, '', '');
      resonator.append(node('span', '', character.name));
      const track = node('div', 'interval-chart-track');
      track.setAttribute('aria-hidden', 'true');
      const bar = node('span', 'interval-chart-bar');
      bar.style.width = `${(value ?? 0) / maxValue * 100}%`;
      track.append(bar);
      row.append(resonator, track, node('span', active ? 'interval-chart-value active' : 'interval-chart-value', label));
      fragment.append(row);
    }
    $('interval-chart').replaceChildren(fragment);
    $('interval-chart-empty').hidden = rows.length > 0;
    $('download-interval-chart').disabled = exportingChart || !rows.length;
  }

  function render() {
    if (!model) return;
    renderedAt = Date.now();
    content.dataset.display = displayMode;
    $('version-filter').hidden = view !== 'history';
    $('interval-tools').hidden = view === 'history';
    const ascending = rankingOrder === 'asc';
    $('interval-sort').dataset.order = rankingOrder;
    $('interval-sort').setAttribute('aria-label', ascending ? '升序排列' : '降序排列');
    $('interval-sort-lines').setAttribute('d', ascending ? 'M3 6h3M3 12h6M3 18h9' : 'M3 6h9M3 12h6M3 18h3');
    $('interval-sort-arrow').setAttribute('d', ascending ? 'm15 7 3-3 3 3' : 'm15 17 3 3 3-3');
    document.querySelectorAll('[data-view]').forEach(link => {
      if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    view === 'history' ? renderHistory() : renderRanking();
    if (chartDialog.open) renderRankingChart();
    if (dialog.open) {
      if (model.resonators.has(dialog.dataset.character)) showHistory(dialog.dataset.character);
      else dialog.close();
    }
    clearTimeout(clockTimer);
    nextUpdate = M.nextChange(model.versions, renderedAt);
    clockTimer = setTimeout(render, Math.max(0, nextUpdate - Date.now()));
  }

  function showHistory(id) {
    const character = model.resonators.get(id);
    $('history-name').textContent = character.name;
    $('history-title').textContent = character.title;
    const list = node('ol', 'history-list');
    for (const entry of model.history.get(id)) {
      const item = node('li');
      item.append(node('span', 'history-number', String(entry.ordinal)));
      const detail = node('div');
      detail.append(node('strong', '', `${entry.version} · ${M.bannerLabel(entry, model.history)}`));
      const dates = M.dateRange(entry);
      if (dates) detail.append(node('p', '', dates));
      const status = M.status(entry, Date.now());
      item.append(detail, node('span', status === 'UP 中' ? 'history-status active' : 'history-status', status));
      list.append(item);
    }
    $('character-history').replaceChildren(list);
    dialog.dataset.character = id;
    if (!dialog.open) dialog.showModal();
  }

  async function request(path) {
    const response = await fetch('/resonator-convene/api/' + path,
      {cache: 'no-store', signal: AbortSignal.timeout(12000)});
    if (response.redirected && new URL(response.url).pathname === '/login') {
      location.replace('/login');
      throw new Error('请先登录');
    }
    if (!response.ok) throw new Error('唤取信息暂时无法加载，请稍后重新打开页面。');
    return response.json();
  }

  async function load() {
    try {
      applyDisplayMode(readDisplayMode());
      const catalog = await loadCatalog(document.querySelector('meta[name="data-version"]').content,
        document.querySelector('meta[name="data-revision"]').content);
      acceptCatalog(catalog);
      $('workspace').hidden = false;
      connectEvents();
    } catch (error) {
      $('fatal').textContent = '唤取信息暂时无法加载，请稍后重新打开页面。';
      $('fatal').hidden = false;
    } finally {
      document.querySelector('main').setAttribute('aria-busy', 'false');
    }
  }

  function loadCatalog(version, revision) {
    return CatalogCache.load('resonator-convene',version,revision,()=>request('catalog'),value=>value.versions?.length>0&&value.resonators?.length>0);
  }

  function acceptCatalog(catalog) {
    model = M.prepare(catalog);
    catalogVersion = catalog.version;
    catalogRevision = catalog.revision;
    versionFilter.setOptions([{value: '', label: '全部版本'}, ...model.versions.map(version => ({value: version.version, label: `${version.version} · ${version.title}`}))]);
    render();
  }

  function refreshCatalog() {
    if (!catalogRequest) {
      catalogRequest = request('version').then(async result => {
        if (model && (catalogVersion !== result.version || catalogRevision !== result.revision)) {
          acceptCatalog(await loadCatalog(result.version, result.revision));
        }
      }).finally(() => { catalogRequest = null; });
    }
    return catalogRequest;
  }

  function connectEvents() {
    if (eventSource || !window.EventSource) return;
    eventSource = new EventSource('/resonator-convene/api/events');
    eventSource.addEventListener('open', () => refreshCatalog().catch(() => {}));
    eventSource.addEventListener('access-revoked', () => location.replace('/login'));
    eventSource.addEventListener('uid-removed', () => location.reload());
  }

  function openSettings() {
    settingsPanel.hidden = false;
    settingsButton.setAttribute('aria-expanded', 'true');
  }

  function closeSettings(restoreFocus = false) {
    settingsPinned = false;
    displaySelect.close();
    settingsPanel.hidden = true;
    settingsButton.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      restoringSettingsFocus = true;
      settingsButton.focus({preventScroll: true});
      restoringSettingsFocus = false;
    }
  }

  settingsRoot.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') openSettings();
  });
  settingsRoot.addEventListener('pointerleave', () => {
    if (!settingsPinned && !settingsRoot.contains(document.activeElement)) closeSettings();
  });
  settingsRoot.addEventListener('focusin', () => {
    if (!restoringSettingsFocus) openSettings();
  });
  settingsRoot.addEventListener('focusout', () => requestAnimationFrame(() => {
    if (!settingsRoot.contains(document.activeElement) && !settingsRoot.matches(':hover')) closeSettings();
  }));
  settingsButton.addEventListener('click', () => {
    if (settingsPinned) closeSettings();
    else { settingsPinned = true; openSettings(); }
  });
  settingsPanel.addEventListener('pointerdown', () => { settingsPinned = true; });
  document.addEventListener('pointerdown', event => {
    if (!settingsRoot.contains(event.target)) closeSettings();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !settingsPanel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeSettings(true);
    }
  });
  $('display-mode').addEventListener('change', () => {
    const value = displaySelect.value;
    applyDisplayMode(value);
    $('settings-error').hidden = true;
    try {
      localStorage.setItem(DISPLAY_MODE_KEY, value);
    } catch {
      $('settings-error').textContent = '浏览器未能保存展示方式，重新打开后可能恢复默认。';
      $('settings-error').hidden = false;
    }
  });
  window.addEventListener('storage', event => {
    if (event.key === DISPLAY_MODE_KEY || event.key === null) applyDisplayMode(readDisplayMode());
  });

  $('banner-search').addEventListener('input', render);
  $('version-filter').addEventListener('change', render);
  $('interval-sort').addEventListener('click', () => {
    rankingOrder = rankingOrder === 'desc' ? 'asc' : 'desc';
    render();
  });
  content.addEventListener('click', event => {
    const button = event.target.closest('[data-character]');
    if (button) showHistory(button.dataset.character);
  });
  $('close-history').addEventListener('click', () => dialog.close());
  $('open-interval-chart').addEventListener('click', () => {
    $('interval-chart-error').hidden = true;
    renderRankingChart();
    chartDialog.showModal();
  });
  $('download-interval-chart').addEventListener('click', async () => {
    const rows = rankingRows();
    if (exportingChart || !rows.length) return;
    exportingChart = true;
    $('download-interval-chart').disabled = true;
    $('interval-chart-error').hidden = true;
    try {
      await RankingChart.download(rows, viewTitle, `convene-${view}-${M.today(renderedAt)}.png`);
    } catch {
      $('interval-chart-error').textContent = '图片下载失败，请重试。';
      $('interval-chart-error').hidden = false;
    } finally {
      exportingChart = false;
      $('download-interval-chart').disabled = !rankingRows().length;
    }
  });
  $('close-interval-chart').addEventListener('click', () => chartDialog.close());
  for (const modal of [dialog, chartDialog]) {
    modal.addEventListener('click', event => {
      if (event.target !== modal) return;
      const bounds = modal.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) modal.close();
    });
  }
  const refreshTime = () => { if (model && (Date.now() >= nextUpdate || Date.now() < renderedAt)) render(); };
  const resume = () => { if (model) { applyDisplayMode(readDisplayMode()); refreshTime(); connectEvents(); refreshCatalog().catch(() => {}); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  window.addEventListener('pageshow', resume);
  window.addEventListener('online', resume);
  window.addEventListener('pagehide', () => { eventSource?.close(); eventSource = null; });
  load();
})();
