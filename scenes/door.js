/* 장면: 열린 운전석 문 측면 뷰 (기존 start.html 애니메이션)
   정지 화면 → 탭하면 문 닫힘·카메라 회전 영상 → 마지막 프레임에서 정지.
   전송 성공 후 영상이 끝나야 내비가 열린다 (최대 6초 안전장치). */
'use strict';

const CSS = `
.scene-door .stage{position:absolute;inset:0;background:#070b14;overflow:hidden}
.scene-door .hero{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 50%;display:block}
.scene-door .depart,.scene-door .loop{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 50%;opacity:0;
transition:opacity .28s ease;pointer-events:none;background:#070b14}
.scene-door .depart.show,.scene-door .loop.show{opacity:1}
.scene-door .loop{transition:none}
.scene-door .shade{position:absolute;inset:0;pointer-events:none;
background:linear-gradient(to bottom,rgba(7,11,20,.72) 0%,rgba(7,11,20,0) 15%,rgba(7,11,20,0) 60%,rgba(7,11,20,.78) 86%,#070b14 100%)}
.scene-door .touch{position:absolute;left:70%;top:49%;transform:translate(-50%,-50%);z-index:6;display:flex;flex-direction:column;
align-items:center;gap:14px;pointer-events:none;transition:opacity .3s ease}
.scene-door.departing .touch{opacity:0}
.scene-door .dot{position:relative;width:16px;height:16px;border-radius:50%;background:#fff;
box-shadow:0 0 0 6px rgba(255,255,255,.16),0 0 22px rgba(255,255,255,.6),0 0 38px rgba(232,33,39,.5)}
.scene-door .dot::before,.scene-door .dot::after{content:"";position:absolute;left:50%;top:50%;width:16px;height:16px;box-sizing:border-box;transform:translate(-50%,-50%);
border-radius:50%;border:1.5px solid rgba(255,255,255,.8);animation:doorPulse 2.6s cubic-bezier(.22,.61,.36,1) infinite}
.scene-door .dot::after{animation-delay:-1.3s}
@keyframes doorPulse{0%{transform:translate(-50%,-50%) scale(1);opacity:.85}70%{transform:translate(-50%,-50%) scale(4.4);opacity:0}100%{transform:translate(-50%,-50%) scale(4.4);opacity:0}}
.scene-door .touch-label{font-size:15px;font-weight:700;letter-spacing:.01em;color:#fff;white-space:nowrap;
padding:8px 15px;border-radius:999px;background:rgba(7,11,20,.6);border:1px solid rgba(255,255,255,.24);
-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);text-shadow:0 1px 4px rgba(0,0,0,.5)}
.scene-door.sending .touch-label{animation:doorBlink 1s ease-in-out infinite}
@keyframes doorBlink{50%{opacity:.55}}
@media (prefers-reduced-motion:reduce){
  .scene-door .dot::before,.scene-door .dot::after{animation:none;opacity:0}
  .scene-door.sending .touch-label{animation:none}
  .scene-door .depart,.scene-door .touch{transition:none}
}
`;

const HTML = `
<div class="stage" aria-hidden="true">
  <img class="hero" src="start_hero.webp?v=2" alt="" width="756" height="1344" decoding="async" fetchpriority="high">
  <video class="depart" muted playsinline webkit-playsinline preload="auto" poster="start_hero.webp?v=2" disablepictureinpicture>
    <source src="start_depart.mp4?v=2" type="video/mp4">
  </video>
  <video class="loop" muted loop playsinline webkit-playsinline preload="auto" disablepictureinpicture>
    <source src="start_depart_loop.mp4?v=042" type="video/mp4">
  </video>
  <div class="shade"></div>
</div>
<span class="touch scene-touch">
  <span class="dot"></span>
  <span class="touch-label">운전을 시작합니다</span>
</span>
`;

export function preloadAssets() {
  ['start_hero.webp?v=2', 'start_depart.mp4?v=2', 'start_depart_loop.mp4?v=042'].forEach((src) => {
    const l = document.createElement('link');
    l.rel = 'prefetch';
    l.href = src;
    document.head.appendChild(l);
  });
}

export function create(ctx) {
  const reduced = ctx.reduced;
  let root = null, vid = null, loopVid = null, touchEl = null, labelEl = null;
  let videoState = 'idle'; /* idle | requested | playing | ended | failed | skipped */
  let finishResolve = null;
  let safetyTimer = 0;
  let loadTimer = 0;

  /* 히어로 위 터치 포인트(열린 운전석 문 위치) 배치 */
  const HERO_W = 756, HERO_H = 1344, DOOR_U = 0.655, DOOR_V = 0.6;
  function placeTouch() {
    if (!touchEl) return;
    const w = window.innerWidth, h = window.innerHeight;
    const scale = Math.max(w / HERO_W, h / HERO_H);
    const dw = HERO_W * scale, dh = HERO_H * scale;
    const ox = (w - dw) / 2, oy = (h - dh) / 2;
    touchEl.style.left = Math.round(ox + DOOR_U * dw) + 'px';
    touchEl.style.top = Math.round(oy + DOOR_V * dh) + 'px';
  }
  const onResize = () => placeTouch();

  function settle() {
    if (finishResolve) {
      const r = finishResolve;
      finishResolve = null;
      clearTimeout(safetyTimer);
      r();
    }
  }
  function videoShow() {
    if (videoState === 'requested' || videoState === 'playing') {
      videoState = 'playing';
      vid.classList.add('show');
    }
  }
  function videoFail() {
    if (videoState !== 'requested' && videoState !== 'playing') return;
    videoState = 'failed';
    try { vid.pause(); } catch (e) {}
    vid.classList.remove('show');
    settle();
  }
  const onPlaying = () => videoShow();
  const onLoopPlaying = () => {
    if (loopVid && (videoState === 'ended' || videoState === 'playing')) {
      loopVid.classList.add('show');
    }
  };
  const onEnded = () => {
    /* 문 닫힘 영상이 끝나면 내비 실행을 진행하고, 연장 주행 루프를 이어서 반복 재생 */
    if (videoState === 'playing') {
      videoState = 'ended';
      if (loopVid) {
        try { loopVid.currentTime = 0; } catch (e) {}
        let lp = null;
        try { lp = loopVid.play(); } catch (e) {}
        if (lp && typeof lp.catch === 'function') lp.catch(() => {});
      }
      settle();
    }
  };
  const onError = () => videoFail();

  return {
    mount(el) {
      root = el;
      const style = document.createElement('style');
      style.textContent = CSS;
      root.appendChild(style);
      const wrap = document.createElement('div');
      wrap.innerHTML = HTML;
      while (wrap.firstChild) root.appendChild(wrap.firstChild);
      vid = root.querySelector('.depart');
      loopVid = root.querySelector('.loop');
      touchEl = root.querySelector('.touch');
      labelEl = root.querySelector('.touch-label');
      try { vid.muted = true; } catch (e) {}
      if (loopVid) {
        try { loopVid.muted = true; } catch (e) {}
        loopVid.addEventListener('playing', onLoopPlaying);
      }
      vid.addEventListener('playing', onPlaying);
      vid.addEventListener('ended', onEnded);
      vid.addEventListener('error', onError);
      const src = vid.querySelector('source');
      if (src) src.addEventListener('error', onError);
      placeTouch();
      window.addEventListener('resize', onResize);
      window.addEventListener('orientationchange', onResize);
    },

    onShown() { placeTouch(); },

    depart() {
      root.classList.add('departing');
      if (reduced()) { videoState = 'skipped'; return; }
      videoState = 'requested';
      try { vid.currentTime = 0; } catch (e) {}
      let p = null;
      try { p = vid.play(); } catch (e) { videoFail(); return; }
      if (p && typeof p.then === 'function') p.catch(() => videoFail());
      /* 로드가 늦어 2.5초 안에 시작하지 못하면 영상 때문에 출발이 늦어지지 않게 넘어간다 */
      clearTimeout(loadTimer);
      loadTimer = setTimeout(() => { if (videoState === 'requested') videoFail(); }, 2500);
    },

    finishDeparture() {
      root.classList.add('departing');
      if (videoState === 'ended' || videoState === 'failed' ||
          videoState === 'skipped' || videoState === 'idle') {
        return Promise.resolve();
      }
      /* 문 닫힘·카메라 회전 영상이 끝나면 내비 실행. 영상이 멈춘 채 남으면 6초 안전장치 */
      return new Promise((resolve) => {
        finishResolve = resolve;
        clearTimeout(safetyTimer);
        safetyTimer = setTimeout(settle, 6000);
      });
    },

    revert() {
      clearTimeout(safetyTimer);
      clearTimeout(loadTimer);
      finishResolve = null;
      try { vid.pause(); } catch (e) {}
      vid.classList.remove('show');
      if (loopVid) {
        try { loopVid.pause(); } catch (e) {}
        loopVid.classList.remove('show');
        try { loopVid.currentTime = 0; } catch (e) {}
      }
      root.classList.remove('departing');
      videoState = 'idle';
      try { vid.currentTime = 0; } catch (e) {}
    },

    reset() {
      this.revert();
      return Promise.resolve();
    },

    setSending(b) {
      if (!root) return;
      root.classList.toggle('sending', !!b);
      if (labelEl) labelEl.textContent = b ? '전송 중…' : '운전을 시작합니다';
    },

    unmount() {
      clearTimeout(safetyTimer);
      clearTimeout(loadTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      if (loopVid) {
        loopVid.removeEventListener('playing', onLoopPlaying);
        try { loopVid.pause(); } catch (e) {}
      }
      if (vid) {
        vid.removeEventListener('playing', onPlaying);
        vid.removeEventListener('ended', onEnded);
        vid.removeEventListener('error', onError);
        try { vid.pause(); } catch (e) {}
      }
    }
  };
}
