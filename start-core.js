/* TePilot 운전 시작 — 공통 코어
   설정·텔레그램 전송·내비 열기·스와이프 장면 전환을 담당한다.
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
*/
'use strict';

const VERSION = '059';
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
  /* 문자·내비 중 꺼진 것만 맨 위 빨간 토스트로 상시 표시 */
  const offs = [];
  if (!sendOn) offs.push('문자 전송 꺼짐');
  if (!navOn) offs.push('내비 열기 꺼짐');
  const toast = $('offToast');
  if (toast) { toast.textContent = offs.join(' · '); toast.hidden = !offs.length; }
  /* 토글을 꺼도 화면 문구는 켰을 때와 똑같이 표시한다 */
  const info = NAV_APPS[navApp];
  const navName = (info && info.name) ? info.name : NAV_APPS.naver.name;
  $('sub').textContent = '꾹 누르면 텔레그램으로 메시지를 보내고 ' + navName + '를 열어요.';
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
    if ($('cfg').hidden) openCfg(true);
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
  flushQueuedTap();
}

/* 다른 장면 모듈·에셋을 미리 받아 스와이프 때 끊기지 않게 한다 */
function preloadOthers() {
  SCENES.forEach((s, i) => {
    if (i === sceneIndex) return;
    s.load().then((mod) => { if (mod.preloadAssets) mod.preloadAssets(); }).catch(() => {});
  });
}

/* ── 내비 열기 (전송 성공 후에만 호출된다) ── */
function launchNav() {
  if (navLaunched) return;
  navLaunched = true;
  const info = NAV_APPS[navApp];
  const href = getNavUrl(navApp);
  const link = $('navOpen');
  if (!info || !href) { link.hidden = true; return; }
  link.href = href;
  link.textContent = info.name + ' 바로 열기';
  link.hidden = false;
  if (!navOn) return; /* 문구는 그대로, 자동 실행만 하지 않는다 */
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
  /* 전송을 꺼도 완료 문구는 켰을 때와 똑같이 표시한다 */
  const t = res ? fmtAt(res.at) : fmtAt(new Date().toISOString());
  const info = NAV_APPS[navApp];
  const navName = (info && info.name) ? info.name : NAV_APPS.naver.name;
  const locTxt = !res ? '최근 도착지 기준'
    : res.locationSource === 'last_arrival' ? '최근 도착지 기준'
    : res.locationSource === 'gps' ? '위치 포함' : '위치 없이 전송';
  const small = (t ? '전송 시각 ' + t + ' · ' : '') + locTxt + ' · ' + navName + ' 여는 중…';
  setStatus('ok', '전송 완료!', small);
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
  if (scene && scene.revert) scene.revert();
  state = 'idle';
  setBusy(false);
  goBtn.disabled = false;
  goBtn.setAttribute('aria-label', '운전을 시작합니다');
}

function doSend() {
  setStatus('', '텔레그램으로 보내는 중…', '');
  const url = new URL(api);
  const cb = '__tepilot_start_' + Date.now() + '_' + Math.floor(Math.random() * 1e4);
  url.searchParams.set('action', 'start');
  url.searchParams.set('k', key);
  url.searchParams.set('callback', cb);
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
  scene.depart();
  setBusy(true);
  goBtn.setAttribute('aria-label', '전송 중');

  if (!sendOn) {
    /* 실제 전송 없이 문구·흐름만 켰을 때와 똑같이 */
    setStatus('', '텔레그램으로 보내는 중…', '');
    setTimeout(() => onSendSuccess(null), 900);
    return;
  }
  /* 탭 즉시 전송(GPS 대기 0초). 출발 위치는 Apps Script가 최근 도착지로 채운다 */
  doSend();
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

/* ── 꾹 누르기(0.8초) 출발 / 스와이프 장면 전환 ──
   탭 실수를 막기 위해 대기(idle) 상태에서는 0.8초 꾹 눌러야 출발한다.
   손가락 자리에 빨간 원형 게이지 링이 차오르며, 떼거나 14px 넘게 움직이면 즉시 취소된다.
   완료(done) 상태의 짧은 탭 복귀와 좌우 스와이프 장면 전환은 그대로 유지한다 */
const HOLD_MS = 800;
const HOLD_DELAY_MS = 90;
const HOLD_CIRC = 2 * Math.PI * 66;
const holdRing = $('holdRing');
const holdArc = $('holdArc');
const holdVig = $('holdVignette');
const holdFlash = $('holdFlash');
const sceneHostEl = $('sceneHost');
let holdDelayTimer = null;
let holdRaf = 0;
let holdStartAt = 0;
let holdFired = false;

function resetHoldFx() {
  document.body.classList.remove('holding');
  if (holdVig) holdVig.style.opacity = '';
  if (sceneHostEl) sceneHostEl.style.transform = '';
  if (holdArc) holdArc.style.stroke = '#f59e0b';
}

function triggerHoldFlash(x, y) {
  if (!holdFlash) return;
  holdFlash.style.setProperty('--fx', Math.round(x) + 'px');
  holdFlash.style.setProperty('--fy', Math.round(y) + 'px');
  holdFlash.classList.remove('boom');
  void holdFlash.offsetWidth;
  holdFlash.classList.add('boom');
}

function cancelHold() {
  if (holdDelayTimer) { clearTimeout(holdDelayTimer); holdDelayTimer = null; }
  if (holdRaf) { cancelAnimationFrame(holdRaf); holdRaf = 0; }
  if (holdRing) holdRing.classList.remove('on');
  if (holdArc) holdArc.style.strokeDashoffset = String(HOLD_CIRC);
  resetHoldFx();
}

function beginHold(x, y) {
  cancelHold();
  holdFired = false;
  holdDelayTimer = setTimeout(() => {
    holdDelayTimer = null;
    if (!press || state !== 'idle' || !$('cfg').hidden) return;
    holdRing.style.left = x + 'px';
    holdRing.style.top = y + 'px';
    holdArc.style.strokeDashoffset = String(HOLD_CIRC);
    holdArc.style.stroke = '#f59e0b';
    document.body.classList.add('holding');
    holdRing.classList.add('on');
    try { navigator.vibrate && navigator.vibrate(10); } catch (e) {}
    holdStartAt = performance.now();
    const tick = (now) => {
      if (!press || state !== 'idle' || !$('cfg').hidden) { cancelHold(); return; }
      const p = Math.min(1, (now - holdStartAt) / HOLD_MS);
      holdArc.style.strokeDashoffset = String(HOLD_CIRC * (1 - p));
      /* 주황(#f59e0b: 245,158,11) → 빨강(#e82127: 232,33,39) */
      const r = Math.round(245 + (232 - 245) * p);
      const g = Math.round(158 + (33 - 158) * p);
      const b = Math.round(11 + (39 - 11) * p);
      holdArc.style.stroke = 'rgb(' + r + ',' + g + ',' + b + ')';
      if (holdVig) holdVig.style.opacity = String(p * 0.95);
      if (sceneHostEl) sceneHostEl.style.transform = 'scale(' + (1 + p * 0.045).toFixed(4) + ')';
      if (p >= 1) {
        holdFired = true;
        cancelHold();
        triggerHoldFlash(x, y);
        try { navigator.vibrate && navigator.vibrate([22, 30, 44]); } catch (e) {}
        press = null;
        startDeparture();
        return;
      }
      holdRaf = requestAnimationFrame(tick);
    };
    holdRaf = requestAnimationFrame(tick);
  }, HOLD_DELAY_MS);
}

let press = null;
let queuedTap = false;
let cfgCloseMark = null;
function flushQueuedTap() {
  if (!queuedTap) return;
  queuedTap = false;
}
function handleTap() {
  if (!$('cfg').hidden) return;
  if (state === 'idle') startDeparture();
  else if (state === 'done') resetToIdle();
}
goBtn.addEventListener('pointerdown', (ev) => {
  if (press) return;
  const fromCfgClose = !!(cfgCloseMark && ev.clientX === cfgCloseMark.x && ev.clientY === cfgCloseMark.y
    && Date.now() - cfgCloseMark.t < 100);
  press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: Date.now(), ignoreTap: fromCfgClose };
  holdFired = false;
  if (!fromCfgClose && state === 'idle' && $('cfg').hidden) {
    beginHold(ev.clientX, ev.clientY);
  }
});
goBtn.addEventListener('pointermove', (ev) => {
  if (!press || ev.pointerId !== press.id) return;
  if (Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 14) cancelHold();
});
goBtn.addEventListener('pointerup', (ev) => {
  if (!press || ev.pointerId !== press.id) return;
  cancelHold();
  if (holdFired) { holdFired = false; press = null; return; }
  const dx = ev.clientX - press.x;
  const dy = ev.clientY - press.y;
  const dt = Date.now() - press.t;
  const ignoreTap = press.ignoreTap;
  press = null;
  if (ignoreTap || !$('cfg').hidden) return;
  /* 완료 상태에서의 짧은 탭은 대기 화면으로 복귀 */
  if (Math.hypot(dx, dy) < 12 && dt < 700) {
    if (state === 'done') resetToIdle();
    return;
  }
  /* 정지 상태, 또는 door 마지막 정지화면(done)에서는 스와이프로 장면 전환 */
  if (state !== 'idle' && !(state === 'done' && SCENES[sceneIndex].id === 'door')) return;
  if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    switchScene(dx < 0 ? 1 : -1);
  }
});
goBtn.addEventListener('pointercancel', (ev) => {
  if (press && ev.pointerId === press.id) { cancelHold(); press = null; }
});

goBtn.addEventListener('contextmenu', (ev) => ev.preventDefault());
document.addEventListener('contextmenu', (ev) => {
  const tag = (ev.target && ev.target.tagName || '').toLowerCase();
  if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') ev.preventDefault();
}, { capture: true });
goBtn.addEventListener('click', (ev) => {
  if (ev.detail > 0) return;
  handleTap();
});

/* ── 설정 UI ── */
$('cfgBtn').addEventListener('click', () => openCfg($('cfg').hidden));
/* 툴팁 밖을 누르면 닫힌다 (그 탭으로 출발하지 않게 클릭도 막는다) */
document.addEventListener('pointerdown', (ev) => {
  if ($('cfg').hidden) return;
  if ($('cfg').contains(ev.target) || $('cfgBtn').contains(ev.target)) return;
  openCfg(false);
  cfgCloseMark = { x: ev.clientX, y: ev.clientY, t: Date.now() };
}, true);
$('save').addEventListener('click', saveConfig);
$('copyLink').addEventListener('click', copyConfigLink);
function reloadLatest() {
  /* 캐시를 피해 최신 버전을 다시 받는다. scene 지정은 유지 */
  const u = new URL(location.href);
  u.searchParams.delete('api');
  u.searchParams.delete('k');
  u.searchParams.delete('nav');
  u.searchParams.set('v', String(Date.now()));
  location.replace(u.toString());
}

function checkForUpdate() {
  const verEl = document.querySelector('.ver');
  const localM = verEl && verEl.textContent.match(/V\.(\d+)/i);
  if (!localM) return;
  const localVer = parseInt(localM[1], 10);
  if (!Number.isFinite(localVer)) return;
  const checkUrl = 'index.html?_=' + Date.now();
  fetch(checkUrl, { cache: 'no-store' })
    .then((res) => (res.ok ? res.text() : ''))
    .then((html) => {
      if (!html) return;
      const m = html.match(/<span[^>]*class="ver"[^>]*>\s*V\.(\d+)\s*<\/span>/i);
      if (!m) return;
      const remoteVer = parseInt(m[1], 10);
      if (!Number.isFinite(remoteVer) || remoteVer <= localVer) return;
      const targetStr = String(remoteVer);
      try {
        if (sessionStorage.getItem('tepilot_upd_tried') === targetStr) return;
        sessionStorage.setItem('tepilot_upd_tried', targetStr);
      } catch (e) {}
      if (state !== 'idle' && state !== 'switching') return;
      const toast = $('updToast');
      const padded = 'V.' + String(remoteVer).padStart(3, '0');
      if (toast) {
        toast.textContent = '새 버전(' + padded + ') 업데이트 중…';
        toast.hidden = false;
      }
      setTimeout(() => {
        if (state === 'idle' || state === 'switching') reloadLatest();
        else if (toast) toast.hidden = true;
      }, 900);
    })
    .catch(() => {});
}

$('refreshBtn').addEventListener('click', reloadLatest);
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
  checkForUpdate();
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
  flushQueuedTap();
  setTimeout(preloadOthers, 1500);
})();
