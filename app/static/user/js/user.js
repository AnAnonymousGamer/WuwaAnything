'use strict';
const username = document.body.dataset.username;
let uid = document.body.dataset.uid, busy = false;
const deleteDialog = document.getElementById('delete-uid-dialog');
const deleteForm = document.getElementById('delete-uid-form');
const deleteInput = document.getElementById('delete-uid-confirmation');
let deletingUid = '';
function updateDeleteButton() {
  document.getElementById('final-delete-uid').disabled = busy || !deletingUid || deleteInput.value !== `我确认删除UID${deletingUid}`;
}
function clearProgress() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key === 'wuwa.cache.v1' || key === 'wuwa.pending.v1' || key.startsWith('wuwa.matrix.')) localStorage.removeItem(key);
    }
  } catch {}
}
function remember(account, selected) {
  try {
    localStorage.setItem('wuwa.account', account);
    localStorage.setItem('wuwa.active-uid', selected);
  } catch {}
}
if (!username) { clearProgress(); remember('', ''); }
document.querySelectorAll('input').forEach(input => {
  input.addEventListener('input', () => {
    input.form?.querySelectorAll('input').forEach(field => field.setCustomValidity(''));
  });
});
function invalid(input, message) {
  input.setCustomValidity(message);
  input.reportValidity();
}
async function submit(action, payload, field = null, method = 'POST') {
  if (busy) return null;
  busy = true;
  if (field) field.setCustomValidity('');
  document.querySelectorAll('button').forEach(button => { button.disabled = true; });
  try {
    const response = await fetch(action === 'login' ? '/login' : '/user/' + action, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: {'Content-Type': 'application/json', ...(username ? {'X-Username': username} : {})},
      body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
    });
    if (response.redirected) { clearProgress(); location.replace('/login'); return null; }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '操作失败，请重试。');
    return result;
  } catch (error) {
    const message = error.message === 'Failed to fetch' ? '连接失败，请重试。' : error.message;
    if (field) invalid(field, message);
    else alert(message);
    return null;
  } finally {
    busy = false;
    document.querySelectorAll('button').forEach(button => { button.disabled = false; });
    updateDeleteButton();
  }
}
function useUid(result) {
  uid = result.uid;
  document.body.dataset.uid = uid;
  clearProgress();
  remember(username, uid);
  const list = document.getElementById('uid-list');
  list.replaceChildren(...result.uids.map(value => {
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.uid = value;
    button.className = 'uid-option'; button.textContent = value;
    button.setAttribute('aria-pressed', String(value === uid));
    return button;
  }));
  list.hidden = !result.uids.length;
  document.getElementById('uid-actions').hidden = !result.uids.length;
}
document.getElementById('uid-list').addEventListener('click', async event => {
  const button = event.target.closest('[data-uid]');
  if (!button || button.dataset.uid === uid) return;
  const result = await submit('uid', {uid: button.dataset.uid});
  if (result) useUid(result);
});
document.getElementById('delete-uid').addEventListener('click', () => {
  if (!uid || busy) return;
  deletingUid = uid;
  document.getElementById('delete-uid-title').textContent = `删除 UID ${deletingUid}`;
  document.getElementById('delete-uid-message').textContent = `确认删除 UID ${deletingUid} 及其成就、矩阵存档？`;
  document.getElementById('delete-uid-label').textContent = `请输入“我确认删除UID${deletingUid}”`;
  updateDeleteButton();
  deleteDialog.showModal();
});
document.getElementById('confirm-delete-uid').addEventListener('click', () => {
  document.getElementById('delete-uid-review').hidden = true;
  deleteForm.hidden = false;
  deleteInput.focus();
});
document.querySelectorAll('[data-cancel-delete]').forEach(button => {
  button.addEventListener('click', () => { if (!busy) deleteDialog.close(); });
});
deleteDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
deleteDialog.addEventListener('close', () => {
  deletingUid = '';
  deleteForm.reset();
  deleteInput.setCustomValidity('');
  deleteForm.hidden = true;
  document.getElementById('delete-uid-review').hidden = false;
  updateDeleteButton();
});
deleteInput.addEventListener('input', updateDeleteButton);
deleteForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || !deletingUid || deleteInput.value !== `我确认删除UID${deletingUid}`) return;
  const result = await submit('uids', {uid: deletingUid, confirmation: deleteInput.value}, deleteInput, 'DELETE');
  if (result) { deleteDialog.close(); useUid(result); }
});
document.getElementById('uid-form').addEventListener('submit', async event => {
  event.preventDefault();
  const field = document.getElementById('new-uid');
  const result = await submit('uids', {uid: field.value.trim()}, field);
  if (result) { useUid(result); event.target.reset(); }
});
document.getElementById('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const field = document.getElementById('password');
  const result = await submit('login', {username: document.getElementById('username').value.trim(), password: field.value}, field);
  if (result) { clearProgress(); remember(result.username, result.uid); location.replace(result.uids.length ? '/' : '/user'); }
});
document.getElementById('logout').addEventListener('click', async () => {
  if (await submit('logout', {})) { clearProgress(); remember('', ''); location.replace('/login'); }
});
document.getElementById('password-form').addEventListener('submit', async event => {
  event.preventDefault();
  const password = document.getElementById('new-password').value;
  const confirmation = document.getElementById('confirm-password');
  if (password !== confirmation.value) { invalid(confirmation, '两次新密码不一致。'); return; }
  const field = document.getElementById('current-password');
  if (await submit('password', {current_password: field.value, password}, field)) {
    clearProgress(); remember('', '');
    location.replace('/login');
  }
});
window.addEventListener('storage', event => {
  if (event.key === 'wuwa.account' && event.newValue !== username) location.replace('/login');
  if (event.key === 'wuwa.active-uid' && username && event.newValue !== uid) location.reload();
});
