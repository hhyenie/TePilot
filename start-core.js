/* TePilot 운전 시작 — 공통 코어
   설정·위치 확인·텔레그램 전송·내비 열기·스와이프 장면 전환을 담당한다.
   애니메이션은 scenes/ 아래 장면 모듈이 맡는다. 새 애니를 추가하려면
   장면 모듈을 만들고 아래 SCENES 목록에 한 줄 등록하면 된다.

   장면 인터페이스 (create(ctx)가 반환):
     mount(root)        정지 화면 표시
     onShown()          전환이 끝나 화면에 자리 잡았을 때 (선택)
     depart()           탭 직후 출발 애니 시작
     finishDeparture()  전송 성공(또는 전송 꺼짐) 후 마무리 애니, 끝나면 resolve
     revert()           전송 실패 시 정지 상태로 복귀
     reset()            완료 상태에서 다시 탭했을 때 처음으로, 끝나면 resolve
     setSending(bool)   전송 중 표시 (선택)
     unmount()          타이머·리스너 정리
   모듈은 preloadAssets()도 내보낼 수 있다 (다른 장면 미리 받기용).
   장면 옵션: locTextMinMs — '현재 위치 확인 중…' 최소 표시 시간
*/
'use strict';

const VERSION = '040';
const SCENES = [
  { id: 'door', name: '측면 뷰', load: () => import('./scenes/door.js?v=' + VERSION) },
  { id: 'top', name: '탑뷰', load: () => import('./scenes/top.js?v=' + VERSION) }
];

const $ = (id) => document.getElementById(id);
const LS_API = 'tepilot_api';
const LS_K = 'tepilot_start_k';
const LS_NAV = 'tepilot_start_nav';
const LS_SEND_ON = 'tepilot_start_send_on';
const LS_NAV_ON = 'tepilot_start_nav_on';
const LS_LAST_SCENE = 'tepilot_start_last_scene';

const NAV_APPS = {
  naver: {
    name: '네이버지도',
    android: 'intent://map?appname=TePilot#Intent;scheme=nmap;package=com.nhn.android.nmap;end',
    fallback: 'nmap://map?appname=TePilot'
  },
  tmap: {
    name: '티맵',
    android: 'intent://#Intent;scheme=tmap;package=com.skt.tmap.ku;end',
    fallback: 'tmap://'
  },
  kakaonavi: {
    name: '카카오내비',
    android: 'intent://#Intent;scheme=kakaonavi;package=com.locnall.KimGiSa;end',
    fallback: 'kakaonavi://'
  },
  google: {
    name: '구글 지도',
    android: 'intent://maps.google.com/#Intent;scheme=https;package=com.google.android.apps.maps;end',
    fallback: 'https://maps.google.com/'
  },
  none: { name: '', android: '', fallback: '' }
};

/* ── 설정 읽기 (URL 파라미터가 있으면 저장) ── */
const q = new URLSearchParams(location.search);
const apiParam = (q.get('api') || '').trim();
const kParam = (q.get('k') || '').trim();
const navParam = (q.get('nav') || '').trim().toLowerCase();
if (apiParam) { try { localStorage.setItem(LS_API, apiParam); } catch (e) {} }
if (kParam) { try { localStorage.setItem(LS_K, kParam); } catch (e) {} }
if (navParam && Object.prototype.hasOwnProperty.call(NAV_APPS, navParam)) {
  try { localStorage.setItem(LS_NAV, navParam); } catch (e) {}
}
/* 설정 복사 링크로 들어온 경우 저장 직후 주소창에서 주소·키를 지운다.
   scene·v 같은 다른 파라미터와 해시는 그대로 둔다 */
if (q.has('api') || q.has('k') || q.has('nav')) {
  try {
    const clean = new URL(location.href);
    clean.searchParams.delete('api');
    clean.searchParams.delete('k');
    clean.searchParams.delete('nav');
    history.replaceState(null, '', clean.pathname + clean.search + clean.hash);
  } catch (e) {}
}
let api = apiParam, key = kParam;
let navApp = (navParam && Object.prototype.hasOwnProperty.call(NAV_APPS, navParam)) ? navParam : '';
if (!api) { try { api = (localStorage.getItem(LS_API) || '').trim(); } catch (e) {} }
if (!key) { try { key = (localStorage.getItem(LS_K) || '').trim(); } catch (e) {} }
if (!navApp) { try { navApp = (localStorage.getItem(LS_NAV) || '').trim().toLowerCase(); } catch (e) {} }
if (!Object.prototype.hasOwnProperty.call(NAV_APPS, navApp)) navApp = 'naver';
let sendOn = true, navOn = true;
try {
  sendOn = localStorage.getItem(LS_SEND_ON) !== '0';
  navOn = localStorage.getItem(LS_NAV_ON) !== '0';
} catch (e) {}

const mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const reduced = () => !!(mqReduce && mqReduce.matches);
const ctx = { reduced };

function getNavUrl(id) {
  const info = NAV_APPS[id];
  if (!info || !info.android) return '';
  const isAndroid = /Android/i.test(navigator.userAgent || '');
  return isAndroid ? info.android : info.fallback;
}

function apiError(v) {
  if (!v) return 'Apps Script 주소를 입력해 주세요.';
  let u;
  try { u = new URL(v); } catch (e) { return '주소 형식이 올바르지 않아요.'; }
  if (u.protocol !== 'https:' || u.hostname !== 'script.google.com') return 'Apps Script 주소(https://script.google.com/…)만 사용할 수 있어요.';
  return '';
}

function fmtAt(at) {
  try {
    const d = new Date(at);
    if (!isNaN(d.getTime())) {
      const p = (n) => String(n).padStart(2, '0');
      return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }
  } catch (e) {}
  const m = String(at || '').match(/T(\d{2}:\d{2}:\d{2})/);
  return m ? m[1] : '';
}

function setStatus(kind, big, small) {
  const st = $('status');
  st.className = 'status' + (kind ? ' ' + kind : '');
  st.textContent = '';
  if (big) { const b = document.createElement('div'); b.className = 'big'; b.textContent = big; st.appendChild(b); }
  if (small) { const s = document.createElement('div'); s.className = 'time'; s.textContent = small; st.appendChild(s); }
}

function updateSub() {
  /* 문자·내비 중 하나라도 꺼져 있으면 설정 버튼에 빨간 점 */
  $('cfgBtn').classList.toggle('offdot', !sendOn || !navOn);
  const info = NAV_APPS[navApp];
  const navName = (navOn && info && info.name) ? info.name : '';
  if (sendOn && navName) $('sub').textContent = '탭하면 텔레그램으로 메시지를 보내고 ' + navName + '를 열어요.';
  else if (sendOn) $('sub').textContent = '탭하면 텔레그램으로 메시지를 보내요.';
  else if (navName) $('sub').textContent = '탭하면 ' + navName + '를 열어요.';
  else $('sub').textContent = '탭하면 출발 애니메이션이 재생돼요.';
}

function openCfg(open) {
  $('cfg').hidden = !open;
  document.body.classList.toggle('cfg-open', !!open);
  $('cfgBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    $('apiIn').value = api || ''; $('kIn').value = key || ''; $('navIn').value = navApp;
    $('sendOnIn').checked = sendOn; $('navOnIn').checked = navOn;
  }
}

function updateConfigState() {
  const e = apiError(api);
  const missing = sendOn && (e || !key);
  const hint = $('hint');
  if (missing) {
    hint.hidden = false;
    hint.textContent = e || (api ? '인증 키가 없어요. 우측 상단 메뉴에서 입력해 주세요.' : 'Apps Script 주소와 인증 키를 우측 상단 메뉴에서 입력해 주세요.');
    openCfg(true);
  } else {
    hint.hidden = true;
  }
  $('cfgBtn').classList.toggle('needed', !!missing);
  updateSub();
}

function saveConfig() {
  const a = $('apiIn').value.trim();
  const kk = $('kIn').value.trim();
  let nv = ($('navIn').value || 'naver').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(NAV_APPS, nv)) nv = 'naver';
  const msg = $('cfgMsg');
  sendOn = $('sendOnIn').checked;
  navOn = $('navOnIn').checked;
  const e = apiError(a);
  if (sendOn && e) { msg.className = 'cfg-msg err'; msg.textContent = e; return; }
  if (sendOn && !kk) { msg.className = 'cfg-msg err'; msg.textContent = '인증 키를 입력해 주세요.'; return; }
  api = a; key = kk; navApp = nv;
  try {
    localStorage.setItem(LS_API, api); localStorage.setItem(LS_K, key); localStorage.setItem(LS_NAV, navApp);
    localStorage.setItem(LS_SEND_ON, sendOn ? '1' : '0');
    localStorage.setItem(LS_NAV_ON, navOn ? '1' : '0');
  } catch (err) {}
  msg.className = 'cfg-msg'; msg.textContent = '저장했어요.';
  updateConfigState();
  setTimeout(() => { if (msg.textContent === '저장했어요.') msg.textContent = ''; }, 1800);
}

/* 설정 복사 링크: 주소·키·내비 선택을 담은 링크를 클립보드에 복사한다.
   다른 브라우저에서 열면 그쪽에 설정이 저장된다. 링크에 키가 들어가니 공유 주의 */
async function copyConfigLink() {
  const msg = $('cfgMsg');
  const a = $('apiIn').value.trim() || api;
  const kk = $('kIn').value.trim() || key;
  const e = apiError(a);
  if (e || !kk) {
    msg.className = 'cfg-msg err';
    msg.textContent = e || '인증 키가 있어야 복사 링크를 만들 수 있어요.';
    return;
  }
  let nv = ($('navIn').value || navApp).trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(NAV_APPS, nv)) nv = navApp;
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set('api', a);
  u.searchParams.set('k', kk);
  u.searchParams.set('nav', nv);
  const link = u.toString();
  let ok = false;
  try {
    await navigator.clipboard.writeText(link);
    ok = true;
  } catch (err) {
    const ta = document.createElement('textarea');
    ta.value = link;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { ok = document.execCommand('copy'); } catch (e2) {}
    ta.remove();
  }
  msg.className = 'cfg-msg' + (ok ? '' : ' err');
  msg.textContent = ok
    ? '복사했어요. 다른 브라우저에서 열면 설정이 저장돼요. 링크에 키가 있으니 공유하지 마세요.'
    : '복사에 실패했어요. 브라우저 권한을 확인해 주세요.';
}

/* ── 장면 관리 ── */
const goBtn = $('go');
const sceneHost = $('sceneHost');
let state = 'idle'; /* idle | sending | finishing | done | returning | switching */
let sceneIndex = 0;
let scene = null;      /* 현재 장면 인스턴스 */
let sceneRoot = null;  /* 현재 장면 DOM */
let navLaunched = false;

function renderDots() {
  const box = $('sceneDots');
  box.textContent = '';
  SCENES.forEach((s, i) => {
    const d = document.createElement('span');
    d.className = 'sdot' + (i === sceneIndex ? ' on' : '');
    box.appendChild(d);
  });
  box.style.display = SCENES.length > 1 ? '' : 'none';
}

async function mountScene(index, dir) {
  const def = SCENES[index];
  const mod = await def.load();
  const inst = mod.create(ctx);
  const root = document.createElement('div');
  root.className = 'scene scene-' + def.id;
  if (dir) {
    root.style.transform = 'translateX(' + (dir > 0 ? '100%' : '-100%') + ')';
    root.style.opacity = '0.4';
  }
  sceneHost.appendChild(root);
  inst.mount(root);
  return { inst, root };
}

async function showScene(index, dir) {
  const prevInst = scene, prevRoot = sceneRoot;
  const { inst, root } = await mountScene(index, dir);
  scene = inst; sceneRoot = root; sceneIndex = index;
  renderDots();
  try { localStorage.setItem(LS_LAST_SCENE, SCENES[index].id); } catch (e) {}
  if (dir && prevRoot) {
    void root.offsetWidth; /* 시작 위치 확정 후 전환 */
    root.style.transform = 'translateX(0)';
    root.style.opacity = '1';
    prevRoot.style.transform = 'translateX(' + (dir > 0 ? '-100%' : '100%') + ')';
    prevRoot.style.opacity = '0.4';
    await new Promise((r) => setTimeout(r, reduced() ? 0 : 400));
    if (prevInst && prevInst.unmount) prevInst.unmount();
    prevRoot.remove();
  }
  root.style.transform = '';
  root.style.opacity = '';
  if (inst.onShown) inst.onShown();
}

async function switchScene(dir) {
  if ((state !== 'idle' && state !== 'done') || SCENES.length < 2) return;
  state = 'switching';
  document.body.classList.remove('driving');
  $('navOpen').hidden = true;
  setStatus('', '', '');
  const next = (sceneIndex + dir + SCENES.length) % SCENES.length;
  try {
    await showScene(next, dir);
  } catch (e) { /* 장면 로드 실패 시 현재 장면 유지 */ }
  state = 'idle';
}

/* 다른 장면 모듈·에셋을 미리 받아 스와이프 때 끊기지 않게 한다 */
function preloadOthers() {
  SCENES.forEach((s, i) => {
    if (i === sceneIndex) return;
    s.load().then((mod) => { if (mod.preloadAssets) mod.preloadAssets(); }).catch(() => {});
  });
}

/* ── 내비 열기 ── */
function showNavLink() {
  if (!navOn) { $('navOpen').hidden = true; return ''; }
  const info = NAV_APPS[navApp];
  const href = getNavUrl(navApp);
  const link = $('navOpen');
  if (!info || !href) { link.hidden = true; return ''; }
  link.href = href;
  link.textContent = info.name + ' 바로 열기';
  link.hidden = false;
  return href;
}

function launchNav() {
  if (navLaunched) return;
  navLaunched = true;
  const href = showNavLink();
  if (!href) return;
  setTimeout(() => {
    try { location.href = href; } catch (e) {}
  }, 350);
}

function setBusy(b) {
  goBtn.disabled = b;
  goBtn.classList.toggle('sending', b);
  goBtn.setAttribute('aria-busy', b ? 'true' : 'false');
  if (scene && scene.setSending) scene.setSending(b);
}

/* ── 출발 흐름 ── */
async function onSendSuccess(res) {
  if (res) {
    const t = fmtAt(res.at);
    const info = NAV_APPS[navApp];
    const locTxt = res.hasLocation ? '위치 포함' : '위치 없이 전송';
    let small = (t ? '전송 시각 ' + t + ' · ' : '') + locTxt;
    if (navOn && info && info.name) small += ' · ' + info.name + ' 여는 중…';
    setStatus('ok', '전송 완료!', small);
  }
  state = 'finishing';
  try { await scene.finishDeparture(); } catch (e) {}
  launchNav();
  state = 'done';
  setBusy(false);
  goBtn.disabled = false;
  goBtn.setAttribute('aria-label', '대기 화면으로 돌아가기');
}

function onSendFail(kind, big, small) {
  document.body.classList.remove('driving');
  setStatus(kind, big, small);
  showNavLink();
  if (scene && scene.revert) scene.revert();
  state = 'idle';
  setBusy(false);
  goBtn.disabled = false;
  goBtn.setAttribute('aria-label', '운전을 시작합니다');
}

function doSend(loc) {
  setStatus('', '텔레그램으로 보내는 중…', '');
  const url = new URL(api);
  const cb = '__tepilot_start_' + Date.now() + '_' + Math.floor(Math.random() * 1e4);
  url.searchParams.set('action', 'start');
  url.searchParams.set('k', key);
  url.searchParams.set('callback', cb);
  if (loc) {
    url.searchParams.set('lat', String(Math.round(loc.lat * 1e6) / 1e6));
    url.searchParams.set('lng', String(Math.round(loc.lng * 1e6) / 1e6));
  }
  let done = false, sc = null, timer = 0;
  const cleanup = () => {
    clearTimeout(timer);
    try { delete window[cb]; } catch (err) { window[cb] = undefined; }
    if (sc && sc.parentNode) sc.parentNode.removeChild(sc);
  };
  const finish = (res, errMsg) => {
    if (done) return;
    done = true; cleanup();
    if (errMsg) { onSendFail('err', '전송하지 못했어요.', errMsg); return; }
    if (res && res.ok && res.sent) { onSendSuccess(res); }
    else if (res && res.error === 'unauthorized') {
      onSendFail('err', '인증 키가 올바르지 않아요.', '⚙ 설정에서 키를 확인해 주세요.');
    } else {
      onSendFail('err', '전송에 실패했어요.', res && res.error ? String(res.error) : '잠시 후 다시 시도해 주세요.');
    }
  };
  window[cb] = (data) => finish(data, null);
  sc = document.createElement('script');
  sc.src = url.toString();
  sc.async = true;
  sc.onerror = () => finish(null, '응답을 불러오지 못했어요. 주소와 공개 범위를 확인해 주세요.');
  timer = setTimeout(() => finish(null, '응답 시간이 초과됐어요 (12초).'), 12000);
  document.head.appendChild(sc);
}

function startDeparture() {
  const e = apiError(api);
  if (sendOn && (e || !key)) {
    setStatus('err', e || '인증 키가 필요해요.', '우측 상단 메뉴에서 입력해 주세요.');
    openCfg(true);
    return;
  }
  document.body.classList.add('driving');
  state = 'sending';
  navLaunched = false;
  $('navOpen').hidden = true;
  const startedAt = Date.now();
  scene.depart();
  setBusy(true);
  goBtn.setAttribute('aria-label', '전송 중');

  if (!sendOn) {
    setStatus('', '', '');
    onSendSuccess(null);
    return;
  }
  setStatus('', '현재 위치 확인 중…', '');
  const minMs = (scene && scene.locTextMinMs) || 0;
  const sendAfterLocText = (loc) => {
    const wait = Math.max(0, startedAt + minMs - Date.now());
    if (wait > 0) setTimeout(() => doSend(loc), wait);
    else doSend(loc);
  };
  if (!(navigator.geolocation && navigator.geolocation.getCurrentPosition)) {
    sendAfterLocText(null);
    return;
  }
  let locDone = false;
  const locTimer = setTimeout(() => {
    if (locDone) return;
    locDone = true;
    sendAfterLocText(null);
  }, 6300);
  const onLoc = (coords) => {
    if (locDone) return;
    locDone = true;
    clearTimeout(locTimer);
    const la = coords ? Number(coords.latitude) : NaN;
    const ln = coords ? Number(coords.longitude) : NaN;
    if (isFinite(la) && isFinite(ln) && la >= -90 && la <= 90 && ln >= -180 && ln <= 180) {
      sendAfterLocText({ lat: la, lng: ln });
    } else {
      sendAfterLocText(null);
    }
  };
  try {
    navigator.geolocation.getCurrentPosition(
      (pos) => onLoc(pos && pos.coords),
      () => onLoc(null),
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 15000 }
    );
  } catch (err) {
    onLoc(null);
  }
}

async function resetToIdle() {
  state = 'returning';
  navLaunched = false;
  $('navOpen').hidden = true;
  setStatus('', '', '');
  setBusy(true);
  goBtn.setAttribute('aria-label', '대기 화면으로 돌아가는 중');
  try { await scene.reset(); } catch (e) {}
  document.body.classList.remove('driving');
  state = 'idle';
  setBusy(false);
  goBtn.disabled = false;
  goBtn.setAttribute('aria-label', '운전을 시작합니다');
}

/* ── 탭 / 스와이프 ── */
let press = null;
let suppressClickUntil = 0;
goBtn.addEventListener('pointerdown', (ev) => {
  press = { x: ev.clientX, y: ev.clientY, t: Date.now() };
});
goBtn.addEventListener('pointerup', (ev) => {
  if (!press) return;
  const dx = ev.clientX - press.x;
  const dy = ev.clientY - press.y;
  press = null;
  /* 정지 상태, 또는 door 마지막 정지화면(done)에서는 스와이프로 장면 전환 */
  if (state !== 'idle' && !(state === 'done' && SCENES[sceneIndex].id === 'door')) return;
  if (!$('cfg').hidden) return;
  if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    suppressClickUntil = Date.now() + 400;
    switchScene(dx < 0 ? 1 : -1); /* 왼쪽으로 밀면 다음 장면 */
  }
});
goBtn.addEventListener('pointercancel', () => { press = null; });

goBtn.addEventListener('click', () => {
  if (Date.now() < suppressClickUntil) return;
  if (state === 'idle') startDeparture();
  else if (state === 'done') resetToIdle();
});

/* ── 설정 UI ── */
$('cfgBtn').addEventListener('click', () => openCfg($('cfg').hidden));
/* 툴팁 밖을 누르면 닫힌다 (그 탭으로 출발하지 않게 클릭도 막는다) */
document.addEventListener('pointerdown', (ev) => {
  if ($('cfg').hidden) return;
  if ($('cfg').contains(ev.target) || $('cfgBtn').contains(ev.target)) return;
  openCfg(false);
  suppressClickUntil = Date.now() + 400;
}, true);
$('save').addEventListener('click', saveConfig);
$('copyLink').addEventListener('click', copyConfigLink);
$('refreshBtn').addEventListener('click', () => {
  /* 캐시를 피해 최신 버전을 다시 받는다. scene 지정은 유지 */
  const u = new URL(location.href);
  u.searchParams.delete('api');
  u.searchParams.delete('k');
  u.searchParams.delete('nav');
  u.searchParams.set('v', String(Date.now()));
  location.replace(u.toString());
});
['apiIn', 'kIn'].forEach((id) => {
  $(id).addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); saveConfig(); }
  });
});
$('sendOnIn').addEventListener('change', () => {
  sendOn = $('sendOnIn').checked;
  try { localStorage.setItem(LS_SEND_ON, sendOn ? '1' : '0'); } catch (e) {}
  updateConfigState();
});
$('navOnIn').addEventListener('change', () => {
  navOn = $('navOnIn').checked;
  try { localStorage.setItem(LS_NAV_ON, navOn ? '1' : '0'); } catch (e) {}
  updateSub();
});

/* ── 시작: ?scene= 지정이 없으면 랜덤 ── */
(async function init() {
  updateConfigState();
  const wanted = (q.get('scene') || '').trim().toLowerCase();
  let index = SCENES.findIndex((s) => s.id === wanted);
  if (index < 0) index = Math.floor(Math.random() * SCENES.length);
  state = 'switching';
  try {
    await showScene(index, 0);
  } catch (e) {
    /* 첫 장면 로드 실패 시 다른 장면으로 재시도 */
    try { await showScene((index + 1) % SCENES.length, 0); } catch (e2) {}
  }
  state = 'idle';
  setTimeout(preloadOthers, 1500);
})();
