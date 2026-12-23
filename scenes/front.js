/* 장면: 정면 뷰 (동영상 활용)
   정지: 파란 경로 없이 멈춘 차와 도로 점선.
   탭: 파란 경로가 차 아래에서 앞으로 서서히 나타나고, 이어서 점선이 움직인다.
   전송 성공: 차가 화면 앞으로 점점 커지며 다가와 화면을 가득 채우면 내비가 열린다.
   파란 경로는 원본 영상, 없는 상태는 경로를 지운 영상을 겹쳐 클립으로 드러낸다. */
'use strict';

import { FRONT_POSTER, FRONT_NOBLUE, FRONT_BLUE } from './front-assets.js?v=1';

const CSS = `
.scene-front .stage{position:absolute;inset:0;overflow:hidden;
background:linear-gradient(to bottom,#17191d 0%,#1b1d21 55%,#202227 100%)}
.scene-front .zoom{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding-top:15vh;
transform-origin:50% 40%;will-change:transform}
.scene-front.zooming .zoom{transition:transform 1.5s cubic-bezier(.55,.06,.85,.36);transform:scale(2.75) translateY(4%)}
.scene-front.returning .zoom{transition:transform .9s cubic-bezier(.22,.61,.36,1);transform:scale(1) translateY(0)}
.scene-front .frame{position:relative;width:min(112vw,115vh);aspect-ratio:1030/1002;flex:none}
.scene-front .frame video,.scene-front .frame img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.scene-front .blue-layer{clip-path:inset(0 0 100% 0);transition:clip-path .9s cubic-bezier(.22,.61,.36,1)}
.scene-front.blue-on .blue-layer{clip-path:inset(0 0 0 0)}
.scene-front .blue-ext{flex:1;width:min(112vw,115vh);min-height:0;margin-top:-1px;opacity:0;
background:linear-gradient(to bottom,#063cd6 0%,#052fae 38%,#041f72 100%);
clip-path:polygon(17% 0,83% 0,97% 100%,3% 100%);transition:opacity .9s ease .25s}
.scene-front.blue-on .blue-ext{opacity:1}
.scene-front .shade{position:absolute;inset:0;z-index:2;pointer-events:none;
background:linear-gradient(to bottom,rgba(7,11,20,.66) 0%,rgba(7,11,20,0) 14%,rgba(7,11,20,0) 64%,rgba(7,11,20,.78) 90%,#070b14 100%)}
.scene-front .dot{position:absolute;left:50%;top:67%;width:16px;height:16px;transform:translate(-50%,-50%);z-index:6;
border-radius:50%;background:#fff;pointer-events:none;transition:opacity .3s ease;
box-shadow:0 0 0 6px rgba(255,255,255,.16),0 0 22px rgba(255,255,255,.6),0 0 38px rgba(110,170,255,.65)}
.scene-front .dot::before,.scene-front .dot::after{content:"";position:absolute;left:50%;top:50%;width:16px;height:16px;box-sizing:border-box;transform:translate(-50%,-50%);
border-radius:50%;border:1.5px solid rgba(255,255,255,.8);animation:frontPulse 2.6s cubic-bezier(.22,.61,.36,1) infinite}
.scene-front .dot::after{animation-delay:-1.3s}
@keyframes frontPulse{0%{transform:translate(-50%,-50%) scale(1);opacity:.85}70%{transform:translate(-50%,-50%) scale(4.4);opacity:0}100%{transform:translate(-50%,-50%) scale(4.4);opacity:0}}
.scene-front .touch-label{position:absolute;left:50%;top:calc(67% + 38px);transform:translate(-50%,-50%);z-index:6;
pointer-events:none;transition:opacity .3s ease;
font-size:15px;font-weight:700;letter-spacing:.01em;color:#fff;white-space:nowrap;
padding:8px 15px;border-radius:999px;background:rgba(7,11,20,.6);border:1px solid rgba(255,255,255,.24);
-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);text-shadow:0 1px 4px rgba(0,0,0,.5)}
.scene-front.driving .dot,.scene-front.driving .touch-label{opacity:0}
@media (prefers-reduced-motion:reduce){
  .scene-front .dot::before,.scene-front .dot::after{animation:none;opacity:0}
  .scene-front .blue-layer,.scene-front .blue-ext,.scene-front .zoom{transition:none}
}
`;

const HTML = `
<div class="stage" aria-hidden="true">
  <div class="zoom">
    <div class="frame">
      <img class="poster" alt="" width="1030" height="1002" decoding="async" fetchpriority="high">
      <video class="noblue" muted playsinline webkit-playsinline preload="auto" loop disablepictureinpicture></video>
      <video class="blue-layer" muted playsinline webkit-playsinline preload="auto" loop disablepictureinpicture></video>
    </div>
    <div class="blue-ext"></div>
  </div>
  <div class="shade"></div>
</div>
<span class="dot scene-touch"></span>
<span class="touch-label scene-touch">운전을 시작합니다</span>
`;

export function preloadAssets() {}

export function create(ctx) {
  const reduced = ctx.reduced;
  let root = null, vidNo = null, vidBlue = null;
  let timers = [];
  let departAt = 0;

  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function both(fn) { [vidNo, vidBlue].forEach((v) => { if (v) try { fn(v); } catch (e) {} }); }

  function playDriving() {
    both((v) => { v.playbackRate = 0.35; const p = v.play(); if (p) p.catch(() => {}); });
    /* 점선이 서서히 빨라진다 */
    const t0 = performance.now();
    const ramp = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / 1200);
      both((v) => { v.playbackRate = 0.35 + 0.65 * k; });
      if (k >= 1) clearInterval(ramp);
    }, 60);
    timers.push(ramp);
  }

  return {
    locTextMinMs: 700,

    mount(el) {
      root = el;
      const style = document.createElement('style');
      style.textContent = CSS;
      root.appendChild(style);
      const wrap = document.createElement('div');
      wrap.innerHTML = HTML;
      while (wrap.firstChild) root.appendChild(wrap.firstChild);
      vidNo = root.querySelector('.noblue');
      vidBlue = root.querySelector('.blue-layer');
      root.querySelector('.poster').src = FRONT_POSTER;
      vidNo.src = FRONT_NOBLUE;
      vidBlue.src = FRONT_BLUE;
      both((v) => { v.muted = true; });
    },

    depart() {
      departAt = performance.now();
      root.classList.remove('returning', 'zooming');
      root.classList.add('driving');
      /* 파란 경로가 차 아래에서 앞으로 나타난 뒤 점선이 움직인다 */
      requestAnimationFrame(() => root.classList.add('blue-on'));
      if (reduced()) { both((v) => { v.currentTime = 0; }); return; }
      later(playDriving, 750);
    },

    finishDeparture() {
      root.classList.add('driving', 'blue-on');
      if (reduced()) return Promise.resolve();
      /* 최소 주행 시간을 채운 뒤 차가 다가온다 */
      const wait = Math.max(0, 1900 - (performance.now() - departAt));
      return new Promise((resolve) => {
        later(() => {
          root.classList.add('zooming');
          later(resolve, 1550);
        }, wait);
      });
    },

    revert() {
      clearTimers();
      both((v) => { v.pause(); v.currentTime = 0; v.playbackRate = 1; });
      root.classList.remove('driving', 'blue-on', 'zooming', 'returning');
    },

    reset() {
      clearTimers();
      if (reduced() || !root.classList.contains('zooming')) { this.revert(); return Promise.resolve(); }
      root.classList.remove('zooming');
      root.classList.add('returning');
      return new Promise((resolve) => {
        later(() => { this.revert(); resolve(); }, 920);
      });
    },

    setSending() {},

    unmount() {
      clearTimers();
      both((v) => v.pause());
    }
  };
}
