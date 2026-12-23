/* 장면: 후면 탑뷰 (동영상 활용)
   정지: 파란 경로 없이 멈춘 차와 도로 점선.
   탭: 파란 경로가 차 앞에서 위쪽으로 서서히 나타나고, 이어서 점선이 움직인다.
   전송 성공: 차가 위쪽으로 멀어지며 사라지면 내비가 열린다.
   파란 경로는 원본 영상, 없는 상태는 경로를 지운 영상을 겹쳐 클립으로 드러낸다. */
'use strict';

import { REAR_POSTER, REAR_NOBLUE, REAR_BLUE } from './rear-assets.js?v=1';

const CSS = `
.scene-rear .stage{position:absolute;inset:0;overflow:hidden;
background:linear-gradient(to bottom,#17191d 0%,#1b1d21 55%,#202227 100%)}
.scene-rear .zoom{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding-top:7vh;
transform-origin:50% 45%;will-change:transform}
.scene-rear.zooming .zoom{transition:transform 1.35s cubic-bezier(.55,.06,.85,.36);transform:translateY(-64vh) scale(.85)}
.scene-rear.returning .zoom{transition:transform .9s cubic-bezier(.22,.61,.36,1);transform:scale(1) translateY(0)}
.scene-rear .frame{position:relative;width:min(100vw,63vh);aspect-ratio:960/1520;flex:none}
.scene-rear .frame video,.scene-rear .frame img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.scene-rear .lane-dashes{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;transition:opacity .6s ease .7s}
.scene-rear.driving .lane-dashes{opacity:0}
.scene-rear .noblue{opacity:0;transition:opacity .5s ease .7s}
.scene-rear.driving .noblue{opacity:1}
.scene-rear .blue-layer{clip-path:polygon(33% 46%,67% 46%,67% 46%,33% 46%);transition:clip-path .9s cubic-bezier(.22,.61,.36,1)}
.scene-rear.blue-on .blue-layer{clip-path:polygon(31% -2%,69% -2%,67% 46%,33% 46%)}
.scene-rear .shade{position:absolute;inset:0;z-index:2;pointer-events:none;
background:linear-gradient(to bottom,rgba(7,11,20,.66) 0%,rgba(7,11,20,0) 14%,rgba(7,11,20,0) 64%,rgba(7,11,20,.78) 90%,#070b14 100%)}
.scene-rear .dot{position:absolute;left:50%;top:79%;width:16px;height:16px;transform:translate(-50%,-50%);z-index:6;
border-radius:50%;background:#fff;pointer-events:none;transition:opacity .3s ease;
box-shadow:0 0 0 6px rgba(255,255,255,.16),0 0 22px rgba(255,255,255,.6),0 0 38px rgba(110,170,255,.65)}
.scene-rear .dot::before,.scene-rear .dot::after{content:"";position:absolute;left:50%;top:50%;width:16px;height:16px;box-sizing:border-box;transform:translate(-50%,-50%);
border-radius:50%;border:1.5px solid rgba(255,255,255,.8);animation:rearPulse 2.6s cubic-bezier(.22,.61,.36,1) infinite}
.scene-rear .dot::after{animation-delay:-1.3s}
@keyframes rearPulse{0%{transform:translate(-50%,-50%) scale(1);opacity:.85}70%{transform:translate(-50%,-50%) scale(4.4);opacity:0}100%{transform:translate(-50%,-50%) scale(4.4);opacity:0}}
.scene-rear .touch-label{position:absolute;left:50%;top:calc(79% + 38px);transform:translate(-50%,-50%);z-index:6;
pointer-events:none;transition:opacity .3s ease;
font-size:15px;font-weight:700;letter-spacing:.01em;color:#fff;white-space:nowrap;
padding:8px 15px;border-radius:999px;background:rgba(7,11,20,.6);border:1px solid rgba(255,255,255,.24);
-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);text-shadow:0 1px 4px rgba(0,0,0,.5)}
.scene-rear.driving .dot,.scene-rear.driving .touch-label{opacity:0}
@media (prefers-reduced-motion:reduce){
  .scene-rear .dot::before,.scene-rear .dot::after{animation:none;opacity:0}
  .scene-rear .blue-layer,.scene-rear .zoom{transition:none}
}
`;

const HTML = `
<div class="stage" aria-hidden="true">
  <div class="zoom">
    <div class="frame">
      <img class="poster" alt="" width="480" height="760" decoding="async" fetchpriority="high">
      <video class="noblue" muted playsinline webkit-playsinline preload="auto" loop disablepictureinpicture></video>
      <svg class="lane-dashes" viewBox="0 0 960 1520" preserveAspectRatio="none" aria-hidden="true">
        <defs><filter id="rearDashBlur" x="-20%" y="-5%" width="140%" height="110%"><feGaussianBlur stdDeviation="0.9"/></filter></defs>
        <g stroke="#e9edf4" stroke-width="12" stroke-dasharray="182 224" opacity=".55" filter="url(#rearDashBlur)">
          <line x1="116" y1="-40" x2="72" y2="1560"/>
          <line x1="844" y1="-40" x2="888" y2="1560"/>
        </g>
      </svg>
      <video class="blue-layer" muted playsinline webkit-playsinline preload="auto" loop disablepictureinpicture></video>
    </div>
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
      root.querySelector('.poster').src = REAR_POSTER;
      vidNo.src = REAR_NOBLUE;
      vidBlue.src = REAR_BLUE;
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
          later(resolve, 1400);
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
