(() => {
  'use strict';
  const username = document.querySelector('meta[name="username"]').content;
  const uid = document.querySelector('meta[name="user-uid"]').content;
  try {
    localStorage.setItem('wuwa.account', username);
    localStorage.setItem('wuwa.active-uid', uid);
  } catch {}
  window.addEventListener('storage', event => {
    if (event.key === 'wuwa.account' && event.newValue !== username) location.replace('/login');
    if (event.key === 'wuwa.active-uid' && event.newValue !== uid) location.reload();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
})();
