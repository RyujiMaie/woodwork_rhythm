/* WOODWORK リズムゲーム  ―  HTML5 Canvas  (依存ライブラリなし)
   音と映像は assets/mv.mp4 にまとまっていて、ゲームの時計はこの動画の再生位置です。
   → 映像と音は設計上ずれません。譜面はこの動画の時間（秒）で書かれています。 */
(() => {
'use strict';

/* ================= 設定（ここだけ書きかえればOK） ================= */
const CONFIG = {
  SONG_TITLE: 'YES',
  ARTIST: 'WOODWORK',
  VIDEO: 'assets/mv.mp4',             // 映像＋音（これが曲そのもの）
  LINK_URL: 'https://youtu.be/NZ6kO0Ra3Ok',                       // 例: 'https://...'（空ならリンク非表示）
  LINK_LABEL: 'WOODWORKのほかの曲もきいてみる',
  LEAD_IN: 2.0,                       // パート開始前に流す助走（秒）
  COUNT: 1.5,                         // 「2・1」のカウント秒数
};

const DIFFS = {
  easy:   { name: 'かんたん',   sub: 'どこをタップしてもOK',      lanes: 1, P: 0.080, G: 0.150 },
  normal: { name: 'ふつう',     sub: '3レーン',                    lanes: 3, P: 0.060, G: 0.120 },
  hard:   { name: 'むずかしい', sub: '4レーン',                    lanes: 4, P: 0.045, G: 0.090 },
  expert: { name: 'たつじん',   sub: '4レーン＋どうじおし',        lanes: 4, P: 0.045, G: 0.090 },
};
const LANE_VOICE = { 1: [0], 3: [0, 2, 3], 4: [0, 2, 1, 3] };   // レーン→ドラムの種類
const LANE_NAME = { 1: ['TAP'], 3: ['バス', 'スネア', 'シンバル'], 4: ['バス', 'スネア', 'タム', 'シンバル'] };
const KEYS = { 1: ['any'], 3: ['KeyF', 'Space', 'KeyJ'], 4: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'] };
const COARSE = window.matchMedia && matchMedia('(pointer:coarse)').matches;
const KEYLABEL = COARSE ? { 1: ['TAP'], 3: ['', '', ''], 4: ['', '', '', ''] } : { 1: ['TAP'], 3: ['F', 'SPACE', 'J'], 4: ['D', 'F', 'J', 'K'] };
const LANE_COLORS = ['#f3b45a', '#ff8f6b', '#7fd6c2', '#9bb8ff'];
const RANK = [[0.95, 'S'], [0.85, 'A'], [0.70, 'B'], [0, 'C']];

/* ================= ユーティリティ ================= */
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('ww_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('ww_' + k, JSON.stringify(v)); } catch (e) {} },
};
const params = new URLSearchParams(location.search);
const AUTO = params.get('auto') === '1';          // テスト用：自動プレイ
const UNLOCK_ALL = params.get('unlock') === '1';  // テスト用：全解放

const C = window.CHARTS;
const SECTIONS = C.sections;                       // [0, a, b, end]
const PART_NAMES = ['ぜんぶ', 'パート1', 'パート2', 'パート3'];

const state = {
  diff: store.get('diff', 'normal'),
  part: 0,
  speed: store.get('speed', 1.7),
  calibrated: store.get('calibrated', false),
  dvol: store.get('dvol', 0.5),                    // ドラム音の音量（0〜1）
  vol: store.get('vol2', 1),                       // 曲の音量（0〜1。スマホは本体のボタンで）
  fx: store.get('fx', true),
  snd: store.get('snd', true),
  offset: store.get('offset', 0),                  // ms（+ = 音が遅れて聞こえる＝ノーツをおそくする）
  best: store.get('best', {}),
};

/* ================= 画面切替 ================= */
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('on', s.id === id));
  $('btn-pause').hidden = !(id === null);
}
function showNone() {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('on'));
  $('btn-pause').hidden = false;
}

/* ================= 音とビデオ ================= */
// ゲームの時計＝動画の再生位置（currentTime）。更新が間引かれる環境では、更新の合間を補間する。
function makeClock(el) {
  let lc = -1, lp = 0;
  return () => {
    const ct = el.currentTime, p = performance.now();
    if (ct !== lc) { lc = ct; lp = p; return ct; }
    if (el.paused || el.readyState < 3 || p - lp > 120) return ct;     // 止まっている時は補間しない
    return lc + ((p - lp) / 1000) * el.playbackRate;
  };
}
const mv = $('mv');
const clk = makeClock(mv);
let hasVideo = false;
const videoReady = new Promise((ok, ng) => {
  mv.addEventListener('loadeddata', () => { hasVideo = true; $('veil').classList.remove('fallback'); $('mv-warn').hidden = true; ok(); });
  mv.addEventListener('error', () => { hasVideo = false; $('veil').classList.add('fallback'); $('mv-warn').hidden = false; ng(new Error('mv')); });
});
videoReady.catch(() => {});
mv.muted = false; mv.volume = state.vol;
mv.src = CONFIG.VIDEO; mv.load();
function seekTo(t) {
  return new Promise((res) => {
    if (Math.abs(mv.currentTime - t) < 0.01) return res();
    const h = () => { mv.removeEventListener('seeked', h); res(); };
    mv.addEventListener('seeked', h); mv.currentTime = t; setTimeout(res, 20000);
  });
}
function fadeOutAndPause() {
  let v0 = 1; try { v0 = mv.volume; } catch (e) {}
  let k = 0; const id = setInterval(() => {
    k++; try { mv.volume = Math.max(0, v0 * (1 - k / 8)); } catch (e) {}
    if (k >= 8) { clearInterval(id); mv.pause(); try { mv.volume = state.vol; } catch (e) {} }
  }, 40);
}

// タップ音（効果音）だけは Web Audio
let ctx = null;
function ensureCtx() {
  try {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; ctx = new AC({ latencyHint: 'interactive' }); }
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) {}
}
// ドラム（カホン）風の音。voice: 0=バス 1=タム 2=スネア／スラップ 3=シンバル
const _nb = new WeakMap();
function noiseBuf(ac) {
  let b = _nb.get(ac);
  if (!b) { b = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.6), ac.sampleRate); const d = b.getChannelData(0); let x = 12345; for (let i = 0; i < d.length; i++) { x = (x * 1664525 + 1013904223) >>> 0; d[i] = x / 2147483648 - 1; } _nb.set(ac, b); }
  return b;
}
// 生成したドラム音（assets/se/*.wav）。読めなかったときは下の合成音を使う
const SE = [[], [], [], []], SE_GAIN = [0.95, 0.85, 1.0, 0.5], SE_N = { bass: 0, tom: 1, snare: 2, cym: 3 };
let seLoading = null;
function loadSE() {
  if (seLoading || !ctx) return seLoading;
  seLoading = Promise.all(Object.keys(SE_N).flatMap((nm) => [1, 2, 3].map(async (k) => {
    try {
      const r = await fetch('assets/se/' + nm + k + '.wav'); if (!r.ok) return;
      const b = await ctx.decodeAudioData(await r.arrayBuffer()); SE[SE_N[nm]].push(b);
    } catch (e) {}
  })));
  return seLoading;
}
let seRR = [0, 0, 0, 0];
function drumHit(ac, dest, when, voice, vel = 1) {
  if (SE[voice].length) {
    const k = seRR[voice]++ % SE[voice].length, n = ac.createBufferSource(), g = ac.createGain();
    n.buffer = SE[voice][k]; g.gain.value = vel * SE_GAIN[voice]; n.connect(g).connect(dest); n.start(when); return;
  }
  const env = (g, peak, dec) => { g.gain.setValueAtTime(peak, when); g.gain.exponentialRampToValueAtTime(0.0008, when + dec); };
  const tone = (type, f0, f1, tf, peak, dec) => {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, when); o.frequency.exponentialRampToValueAtTime(f1, when + tf);
    env(g, peak * vel, dec); o.connect(g).connect(dest); o.start(when); o.stop(when + dec + 0.03);
  };
  const noise = (ftype, freq, q, peak, dec) => {
    const n = ac.createBufferSource(); n.buffer = noiseBuf(ac);
    const f = ac.createBiquadFilter(); f.type = ftype; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); env(g, peak * vel, dec);
    n.connect(f).connect(g).connect(dest); n.start(when, Math.random() * 0.3); n.stop(when + dec + 0.03);
  };
  if (voice === 0) { tone('sine', 160, 52, 0.09, 1.0, 0.30); noise('bandpass', 450, 0.8, 0.35, 0.025); }
  else if (voice === 1) { tone('sine', 230, 118, 0.12, 0.85, 0.34); tone('triangle', 330, 170, 0.08, 0.25, 0.16); noise('lowpass', 1800, 0.7, 0.22, 0.02); }
  else if (voice === 2) { noise('bandpass', 3200, 0.7, 0.75, 0.15); noise('highpass', 6500, 0.5, 0.35, 0.06); tone('triangle', 200, 150, 0.05, 0.4, 0.10); }
  else { noise('highpass', 7000, 0.6, 0.45, 0.34); noise('bandpass', 10000, 1.2, 0.25, 0.22); }
}
function playDrum(voice, vel = 1) {
  if (!ctx) return;
  drumHit(ctx, ctx.destination, ctx.currentTime, voice, vel * 0.8 * state.dvol);
}

/* ================= キャンバス ================= */
const cv = $('cv'), g2 = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  g2.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

/* ================= ゲーム本体 ================= */
let G = null;   // 進行中のゲーム

function lanesGeom(n) {
  const fw = Math.min(W, Math.max(260, Math.min(560, H * 0.62)));
  const x0 = (W - fw) / 2;
  return { fw, x0, lw: fw / n, hitY: H * 0.8 };
}

function buildNotes(diff, part) {
  const [r0, r1] = part === 0 ? [0, C.duration] : [SECTIONS[part - 1], SECTIONS[part]];
  const notes = C.charts[diff]
    .filter((n) => n[0] >= r0 && n[0] < r1)
    .map((n) => ({ t: n[0], l: n[1], v: n[2] === undefined ? n[1] : n[2], done: false, miss: false }));
  return { notes, r0, r1 };
}

async function startGame() {
  if (!hasVideo) { try { await Promise.race([videoReady, new Promise((_, ng) => setTimeout(ng, 15000))]); } catch (e) { alert('MV（assets/mv.mp4）をよみこめませんでした。\nサーバーごしに開いて、mv.mp4 があるか確認してね（READMEを見てね）。'); return; } }
  ensureCtx(); loadSE();
  const d = DIFFS[state.diff];
  const { notes, r0, r1 } = buildNotes(state.diff, state.part);
  const startOffset = Math.max(0, r0 - CONFIG.LEAD_IN);
  const endTime = Math.min(C.duration, r1 + 1.2);
  G = {
    d, notes, r0, r1, startOffset, endTime, mode: 'seek', goAt: 0, pausedAt: 0, needTap: false,
    idx: 0, score: 0, total: notes.length, combo: 0, maxCombo: 0,
    cnt: { P: 0, G: 0, M: 0 }, energy: 0.12, pen: 0, lastT: performance.now(),
    flash: [], judge: null, lanePress: [], paused: false, finished: false,
  };
  mv.pause(); mv.muted = false; try { mv.volume = state.vol; } catch (e) {}
  showNone();
  requestAnimationFrame(loop);
  await seekTo(startOffset);
  if (!G || G.finished) return;
  G.goAt = performance.now() + CONFIG.COUNT * 1000; G.mode = 'count';
}

// 曲の時刻（秒）＝動画の再生位置 − 端末の音の遅れ
function songNow() {
  if (G.mode === 'seek') return G.startOffset - CONFIG.COUNT - 1;
  if (G.mode === 'count') return G.startOffset - (G.goAt - performance.now()) / 1000;
  return clk() - state.offset / 1000;
}
function now() { return songNow(); }
function eventAge(e) { let a = performance.now() - (e.timeStamp || performance.now()); if (!(a >= 0 && a < 120)) a = 0; return a / 1000; }

function judgeAt(lane, t) {
  if (!G || G.paused || G.finished || G.mode === 'seek' || G.mode === 'count') return;
  const d = G.d;
  let best = null;
  for (let i = G.idx; i < G.notes.length; i++) {
    const n = G.notes[i];
    if (n.t - t > d.G) break;
    if (n.done || n.miss) continue;
    if (d.lanes > 1 && n.l !== lane) continue;
    const dt = Math.abs(n.t - t);
    if (dt <= d.G && (!best || dt < best.dt)) best = { n, dt };
    if (d.lanes === 1 && best) break;
  }
  const ln = d.lanes === 1 ? 0 : lane;
  if (state.snd) { if (best) playDrum(best.n.v, 1); else playDrum(LANE_VOICE[d.lanes][ln], 0.45); }
  G.lanePress[ln] = performance.now();
  if (!best) return;
  best.n.done = true;
  const perfect = best.dt <= d.P;
  G.score += perfect ? 1 : 0.6;
  G.cnt[perfect ? 'P' : 'G']++;
  G.combo++; G.maxCombo = Math.max(G.maxCombo, G.combo);
  G.judge = { text: perfect ? 'PERFECT' : 'GOOD', c: perfect ? '#ffe08a' : '#9be3ff', t: performance.now() };
  if (state.fx) G.flash.push({ l: d.lanes === 1 ? 0 : best.n.l, t: performance.now() });
}

function markMisses(t) {
  const d = G.d;
  while (G.idx < G.notes.length && G.notes[G.idx].t < t - d.G) {
    const n = G.notes[G.idx];
    if (!n.done) { n.miss = true; G.cnt.M++; G.combo = 0; G.pen = Math.min(0.5, G.pen + 0.07); G.judge = { text: 'MISS', c: '#ff9a9a', t: performance.now() }; }
    G.idx++;
  }
}

/* ---------- 描画 ---------- */
function roundRect(x, y, w, h, r) {
  g2.beginPath(); g2.moveTo(x + r, y);
  g2.arcTo(x + w, y, x + w, y + h, r); g2.arcTo(x + w, y + h, x, y + h, r);
  g2.arcTo(x, y + h, x, y, r); g2.arcTo(x, y, x + w, y, r); g2.closePath();
}

function draw(t) {
  g2.clearRect(0, 0, W, H);
  const d = G.d, n = d.lanes, geo = lanesGeom(n), { x0, lw, hitY, fw } = geo;
  const travel = state.speed;
  // レーン
  g2.fillStyle = 'rgba(15,8,3,.45)'; g2.fillRect(x0, 0, fw, H);
  for (let i = 0; i <= n; i++) { g2.fillStyle = 'rgba(255,244,220,.18)'; g2.fillRect(x0 + i * lw - 1, 0, 2, H); }
  // 押下パッド
  const nowMs = performance.now();
  for (let i = 0; i < n; i++) {
    const col = LANE_COLORS[n === 1 ? 0 : i], prs = Math.max(0, 1 - (nowMs - (G.lanePress[i] || -999)) / 160);
    const grad = g2.createLinearGradient(0, hitY, 0, H);
    grad.addColorStop(0, col + (prs > 0 ? 'cc' : '44')); grad.addColorStop(1, 'rgba(0,0,0,.35)');
    g2.fillStyle = grad; g2.fillRect(x0 + i * lw + 2, hitY, lw - 4, H - hitY);
    g2.fillStyle = 'rgba(255,244,220,.75)'; g2.font = '700 ' + Math.max(12, Math.min(18, lw * 0.22)) + 'px sans-serif';
    g2.textAlign = 'center'; const cx = x0 + i * lw + lw / 2, cyy = hitY + (H - hitY) / 2;
    g2.fillText(LANE_NAME[n][i], cx, cyy + (KEYLABEL[n][i] && !COARSE ? 0 : 6));
    if (!COARSE && n > 1) { g2.font = '600 12px sans-serif'; g2.fillStyle = 'rgba(255,244,220,.5)'; g2.fillText(KEYLABEL[n][i], cx, cyy + 20); }
  }
  g2.fillStyle = 'rgba(255,244,220,.9)'; g2.fillRect(x0, hitY - 2, fw, 4);
  // ノーツ
  const nh = Math.max(14, Math.min(22, H * 0.028));
  for (let i = G.idx; i < G.notes.length; i++) {
    const nt = G.notes[i];
    const dt = nt.t - t;
    if (dt > travel) break;
    if (nt.done) continue;
    const y = hitY - (dt / travel) * hitY;
    const ln = n === 1 ? 0 : nt.l;
    const w = lw * (n === 1 ? 0.7 : 0.82), x = x0 + ln * lw + (lw - w) / 2;
    const col = LANE_COLORS[ln];
    if (state.fx) { g2.shadowColor = col; g2.shadowBlur = 12; }
    g2.fillStyle = col; roundRect(x, y - nh / 2, w, nh, nh / 2); g2.fill();
    g2.shadowBlur = 0;
    g2.fillStyle = 'rgba(255,255,255,.55)'; roundRect(x + 4, y - nh / 2 + 3, w - 8, nh * 0.28, 3); g2.fill();
  }
  // ヒットエフェクト
  G.flash = G.flash.filter((f) => nowMs - f.t < 260);
  for (const f of G.flash) {
    const k = (nowMs - f.t) / 260, col = LANE_COLORS[n === 1 ? 0 : f.l];
    g2.globalAlpha = 1 - k; g2.strokeStyle = col; g2.lineWidth = 4;
    g2.beginPath(); g2.arc(x0 + f.l * lw + lw / 2, hitY, 14 + k * 36, 0, Math.PI * 2); g2.stroke();
    g2.globalAlpha = 1;
  }
  // 判定テキスト・コンボ
  g2.textAlign = 'center';
  if (G.judge && nowMs - G.judge.t < 450) {
    const k = (nowMs - G.judge.t) / 450;
    g2.globalAlpha = 1 - k * k; g2.fillStyle = G.judge.c; g2.font = '800 ' + Math.round(H * 0.04) + 'px sans-serif';
    g2.fillText(G.judge.text, W / 2, hitY - H * 0.12 - k * 10); g2.globalAlpha = 1;
  }
  if (G.combo >= 2) {
    g2.fillStyle = 'rgba(255,244,220,.92)'; g2.font = '800 ' + Math.round(H * 0.06) + 'px sans-serif';
    g2.fillText(G.combo, W / 2, H * 0.32);
    g2.font = '600 ' + Math.round(H * 0.02) + 'px sans-serif'; g2.fillText('COMBO', W / 2, H * 0.32 + H * 0.03);
  }
  // HUD
  const sc = Math.round(1000000 * G.score / Math.max(1, G.total));
  g2.textAlign = 'left'; g2.fillStyle = '#fff4dc'; g2.font = '700 ' + Math.max(16, Math.round(H * 0.03)) + 'px sans-serif';
  g2.fillText(String(sc).padStart(7, '0'), 14, Math.max(32, H * 0.055));
  g2.font = '600 12px sans-serif'; g2.fillStyle = 'rgba(255,244,220,.8)';
  g2.fillText('MV ' + Math.round(G.energy * 100) + '%', 14, Math.max(32, H * 0.055) + 18);
  // 進行バー（3パート表示）
  const bx = 14, bw = W - 28 - 56, by = 4, bh = 5;
  const span = G.r1 - G.r0, prog = Math.min(1, Math.max(0, (t - G.r0) / span));
  g2.fillStyle = 'rgba(255,244,220,.2)'; g2.fillRect(bx, by, bw, bh);
  g2.fillStyle = '#f3b45a'; g2.fillRect(bx, by, bw * prog, bh);
  if (state.part === 0) for (let i = 1; i < 3; i++) { g2.fillStyle = 'rgba(18,10,5,.9)'; g2.fillRect(bx + bw * (SECTIONS[i] / C.duration) - 1, by - 1, 2, bh + 2); }
}

function applyVideo() {
  const blur = (1 - G.energy) * 16;       // 鮮明度：ぼかし量
  mv.style.filter = 'blur(' + blur.toFixed(1) + 'px) brightness(' + (0.7 + G.energy * 0.35).toFixed(2) + ')';
}

/* ---------- メインループ ---------- */
function loop() {
  if (!G || G.finished) return;
  if (!G.paused) {
    if (G.mode === 'seek') { g2.clearRect(0, 0, W, H); g2.fillStyle = 'rgba(255,244,220,.9)'; g2.textAlign = 'center'; g2.font = '700 20px sans-serif'; g2.fillText('よみこみ中…', W / 2, H * 0.45); requestAnimationFrame(loop); return; }
    if (G.mode === 'count' && performance.now() >= G.goAt) {
      G.mode = 'run';
      mv.play().catch(() => { G.needTap = true; });
    }
    const t = songNow();
    if (AUTO && G.mode === 'run') {                       // 自動プレイ（テスト用）
      for (let i = G.idx; i < G.notes.length; i++) {
        const n = G.notes[i];
        if (n.t - t > 0.004) break;
        if (!n.done && !n.miss) judgeAt(n.l, n.t);
      }
    }
    if (G.mode === 'run') markMisses(t);
    const nowP = performance.now(), dtp = Math.min(0.1, (nowP - G.lastT) / 1000); G.lastT = nowP;
    G.pen = Math.max(0, G.pen - dtp * 0.03);
    G.energy = Math.max(0, Math.min(1, clarity() - G.pen));
    applyVideo();
    draw(t);
    if (G.mode === 'count') {
      g2.fillStyle = 'rgba(255,244,220,.9)'; g2.textAlign = 'center'; g2.font = '800 ' + Math.round(H * 0.07) + 'px sans-serif';
      g2.fillText(Math.ceil((G.goAt - nowP) / 1000), W / 2, H * 0.45);
    }
    if (G.needTap) { g2.fillStyle = 'rgba(255,244,220,.95)'; g2.textAlign = 'center'; g2.font = '700 22px sans-serif'; g2.fillText('画面をタップして スタート', W / 2, H * 0.55); }
    if (G.mode === 'run' && (t >= G.endTime || (G.idx >= G.notes.length && t > G.r1 + 0.8))) { finish(); return; }
  }
  requestAnimationFrame(loop);
}

function clarity() { return Math.min(1, 0.12 + 0.88 * Math.min(1, (G.score / Math.max(1, G.total)) * 1.08)); }

function stopSound() { fadeOutAndPause(); }

/* ---------- 終了・結果 ---------- */
function rankOf(acc) { for (const [th, r] of RANK) if (acc >= th) return r; return 'C'; }
let lastResult = null;

function finish() {
  G.finished = true; stopSound();
  const acc = G.score / Math.max(1, G.total);
  const score = Math.round(1000000 * acc), rank = rankOf(acc), fc = G.cnt.M === 0;
  const clear = Math.round(clarity() * 100);
  const key = state.diff + ':' + state.part;
  const prev = state.best[key];
  let unlockMsg = '';
  if (!prev || score > prev.score) state.best[key] = { score, rank };
  if (state.diff === 'hard' && state.part === 0 && (rank === 'S' || rank === 'A') && !isExpertUnlocked(true)) {
    state.best.expertUnlocked = true; unlockMsg = '🎉 「たつじん」がかいほうされました！';
  }
  store.set('best', state.best);
  lastResult = { score, rank, fc, clear, cnt: { ...G.cnt }, maxCombo: G.maxCombo, diff: state.diff, part: state.part };
  $('r-title').textContent = CONFIG.SONG_TITLE + ' / ' + DIFFS[state.diff].name + ' / ' + PART_NAMES[state.part];
  $('r-rank').textContent = rank; $('r-score').textContent = String(score).padStart(7, '0');
  $('r-fc').hidden = !fc; $('r-clear').textContent = clear;
  $('r-table').innerHTML = '<tr><td>PERFECT</td><td>' + G.cnt.P + '</td></tr><tr><td>GOOD</td><td>' + G.cnt.G + '</td></tr><tr><td>MISS</td><td>' + G.cnt.M + '</td></tr><tr><td>さいだいコンボ</td><td>' + G.maxCombo + '</td></tr>';
  $('r-unlock').hidden = !unlockMsg; $('r-unlock').textContent = unlockMsg;
  mv.style.filter = 'blur(' + ((1 - clarity()) * 16).toFixed(1) + 'px) brightness(.95)';
  g2.clearRect(0, 0, W, H);
  show('s-result');
  window.__lastResult = lastResult;
}

function isExpertUnlocked(raw) { return UNLOCK_ALL || !!state.best.expertUnlocked; }

/* ================= 入力 ================= */
function tapTime(e) { return songNow() - eventAge(e); }
function laneFromX(x) {
  const n = G.d.lanes; if (n === 1) return 0;
  const { x0, fw } = lanesGeom(n);
  return Math.max(0, Math.min(n - 1, Math.floor(((x - x0) / fw) * n)));
}
cv.addEventListener('pointerdown', (e) => {
  if (!G || G.paused || G.finished) return;
  e.preventDefault();
  if (G.needTap) { mv.play().then(() => { G.needTap = false; }).catch(() => {}); return; }
  judgeAt(laneFromX(e.clientX), tapTime(e));
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') { if (G && !G.finished) togglePause(); return; }
  if (calib.active) { calibTap(e); return; }
  if (!G || G.paused || G.finished) return;
  const n = G.d.lanes;
  if (n === 1) { if (e.code === 'Space') e.preventDefault(); judgeAt(0, tapTime(e)); return; }
  const i = KEYS[n].indexOf(e.code);
  if (i >= 0) { e.preventDefault(); judgeAt(i, tapTime(e)); }
});

/* ================= ポーズ ================= */
function togglePause() {
  if (!G || G.finished || G.mode === 'seek') return;
  if (!G.paused) {
    G.paused = true; G.pausedAt = performance.now(); mv.pause(); $('p-off').textContent = state.offset + ' ms';
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('on')); $('s-pause').classList.add('on');
  } else {
    G.paused = false; $('s-pause').classList.remove('on');
    if (G.mode === 'count') G.goAt += performance.now() - G.pausedAt;
    else mv.play().catch(() => { G.needTap = true; });
    requestAnimationFrame(loop);
  }
}
$('btn-pause').addEventListener('click', togglePause);
$('btn-resume').addEventListener('click', togglePause);
function nudge(d) { state.offset = Math.max(-500, Math.min(500, state.offset + d)); store.set('offset', state.offset); state.calibrated = true; store.set('calibrated', true); $('p-off').textContent = state.offset + ' ms'; }
$('p-minus').addEventListener('click', () => nudge(-10)); $('p-plus').addEventListener('click', () => nudge(10));
$('btn-quit').addEventListener('click', () => { G.finished = true; mv.pause(); G = null; toSelect(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && G && !G.paused && !G.finished) togglePause(); });

/* ================= 選択画面 ================= */
function toSelect() {
  mv.style.filter = 'blur(18px) brightness(.75)'; mv.pause();
  renderSelect(); show('s-select'); $('btn-pause').hidden = true;
}
function renderSelect() {
  const dl = $('diff-list'); dl.innerHTML = '';
  for (const k of Object.keys(DIFFS)) {
    const d = DIFFS[k], lock = k === 'expert' && !isExpertUnlocked();
    const b = document.createElement('button');
    b.className = 'diff' + (state.diff === k ? ' sel' : '') + (lock ? ' lock' : '');
    const best = state.best[k + ':0'];
    b.innerHTML = '<b>' + d.name + (best ? '　<small>' + best.rank + '</small>' : '') + '</b><span>' + (lock ? '🔒 「むずかしい」でAランクいじょうでかいほう' : d.sub) + '</span>';
    b.onclick = () => { if (lock) return; state.diff = k; store.set('diff', k); renderSelect(); };
    dl.appendChild(b);
  }
  const pl = $('part-list'); pl.innerHTML = '';
  PART_NAMES.forEach((nm, i) => {
    const b = document.createElement('button'); b.className = 'chip' + (state.part === i ? ' sel' : '');
    const secs = i === 0 ? C.duration : SECTIONS[i] - SECTIONS[i - 1];
    b.textContent = nm + '（' + Math.floor(secs / 60) + ':' + String(Math.round(secs % 60)).padStart(2, '0') + '）';
    b.onclick = () => { state.part = i; renderSelect(); };
    pl.appendChild(b);
  });
  $('o-dvol').value = String(state.dvol); $('o-dvol-n').textContent = Math.round(state.dvol * 100);
  $('o-vol').value = String(state.vol); $('o-vol-n').textContent = Math.round(state.vol * 100);
  $('o-speed').value = String(state.speed); $('o-fx').checked = state.fx; $('o-snd').checked = state.snd;
  $('o-off').textContent = state.offset; $('o-offset').value = String(state.offset);
  const bk = state.best[state.diff + ':' + state.part];
  $('best-line').textContent = bk ? 'ベスト: ' + String(bk.score).padStart(7, '0') + '（' + bk.rank + '）' : '';
}
$('o-speed').onchange = (e) => { state.speed = parseFloat(e.target.value); store.set('speed', state.speed); };
$('o-dvol').oninput = (e) => { state.dvol = parseFloat(e.target.value); store.set('dvol', state.dvol); $('o-dvol-n').textContent = Math.round(state.dvol * 100); };
$('o-vol').oninput = (e) => { state.vol = parseFloat(e.target.value); store.set('vol2', state.vol); $('o-vol-n').textContent = Math.round(state.vol * 100); try { mv.volume = state.vol; } catch (err) {} };
$('o-offset').oninput = (e) => { state.offset = parseInt(e.target.value, 10); store.set('offset', state.offset); state.calibrated = true; store.set('calibrated', true); $('o-off').textContent = state.offset; };
$('o-fx').onchange = (e) => { state.fx = e.target.checked; store.set('fx', state.fx); };
$('o-snd').onchange = (e) => { state.snd = e.target.checked; store.set('snd', state.snd); };
let calibFromGo = false;
$('btn-go').onclick = () => {
  if (!state.calibrated) { calibFromGo = true; resetCalibUI(); $('calib-back').textContent = 'あとでやる（スキップ）'; show('s-calib'); return; }
  startGame();
};
$('btn-retry').onclick = () => startGame();
$('btn-menu').onclick = () => { G = null; toSelect(); };

$('btn-start').onclick = async () => {
  // iPhoneなどで、あとから自動再生できるように、タップの中で一度だけ動画を再生→停止しておく
  mv.muted = false; ensureCtx();
  const pp = mv.play(); if (pp && pp.catch) pp.catch(() => {});
  $('load-msg').textContent = 'よみこみ中…';
  try { await Promise.race([videoReady, new Promise((_, ng) => setTimeout(ng, 20000))]); }
  catch (e) { $('load-msg').textContent = 'MVがよみこめません。サーバーごしに開いてね（file:// では動きません）'; return; }
  mv.pause(); try { mv.currentTime = 0; } catch (e) {}
  $('load-msg').textContent = '';
  toSelect();
};

/* ================= 調整（キャリブレーション） ================= */
const calib = { active: false, clicks: [], taps: [], el: null, clk: null, url: null };
function makeClickWav(base, step, n) {            // 「ポン」だけの短い音声を作る（本番と同じ<audio>経路で鳴らして測るため）
  const sr = 22050, total = Math.round((base + n * step + 0.6) * sr), pcm = new Int16Array(total);
  for (let k = 0; k < n; k++) {
    const s0 = Math.round((base + k * step) * sr);
    for (let i = 0; i < sr * 0.08; i++) { const v = Math.sin(2 * Math.PI * 880 * i / sr) * Math.exp(-i / (sr * 0.02)) * 0.7; if (s0 + i < total) pcm[s0 + i] = Math.round(v * 32767); }
  }
  const buf = new ArrayBuffer(44 + total * 2), dv = new DataView(buf), wr = (o, t) => { for (let i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
  wr(0, 'RIFF'); dv.setUint32(4, 36 + total * 2, true); wr(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); wr(36, 'data'); dv.setUint32(40, total * 2, true);
  new Int16Array(buf, 44).set(pcm);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
$('btn-calib').onclick = () => { calibFromGo = false; $('calib-back').textContent = 'もどる'; resetCalibUI(); show('s-calib'); };
function resetCalibUI() { $('calib-go').disabled = false; $('calib-go').textContent = 'スタート'; $('calib-msg').textContent = 'スタートをおして、「ポン」に合わせてタップ！（10回）'; }
$('calib-back').onclick = () => {
  calib.active = false; clearTimeout(calib.timer); if (calib.el) { calib.el.onended = null; calib.el.pause(); }
  state.calibrated = true; store.set('calibrated', true); calibFromGo = false; toSelect();
};
$('calib-go').onclick = () => {
  const base = 1.2, step = 0.8, N = 10;
  if (!calib.url) calib.url = makeClickWav(base, step, N);
  calib.el = new Audio(calib.url); calib.clk = makeClock(calib.el); calib.el.volume = 1;
  calib.clicks = []; calib.taps = [];
  for (let i = 0; i < N; i++) calib.clicks.push(base + i * step);
  $('calib-go').disabled = true; $('calib-msg').textContent = 'じゅんび中…';
  calib.el.onended = finishCalib;
  calib.el.play().then(() => {
    calib.active = true; $('calib-msg').textContent = 'ポンに合わせてタップ！　0 / ' + N;
    clearTimeout(calib.timer); calib.timer = setTimeout(finishCalib, (base + N * step + 5) * 1000);
  }).catch(() => { $('calib-go').disabled = false; $('calib-msg').textContent = 'おとが出せませんでした。端末の音量・マナーモードをかくにんして、もういちど！'; });
};
$('s-calib').addEventListener('pointerdown', (e) => { if (calib.active && e.target.closest('button') == null) calibTap(e); });
function calibTap(e) {
  if (!calib.clk) return;
  calib.taps.push(calib.clk() - eventAge(e));
  $('calib-msg').textContent = 'ポンに合わせてタップ！　' + Math.min(calib.taps.length, calib.clicks.length) + ' / ' + calib.clicks.length;
  const pad = $('calib-pad'); pad.classList.add('tapflash'); setTimeout(() => pad.classList.remove('tapflash'), 120);
}
function finishCalib() {
  if (!calib.active) return; calib.active = false; clearTimeout(calib.timer);
  if (calib.el) calib.el.onended = null;
  $('calib-go').disabled = false; $('calib-go').textContent = 'もういちど';
  const errs = [];
  for (const tp of calib.taps) {
    let best = null; for (const c of calib.clicks) { const e = tp - c; if (best === null || Math.abs(e) < Math.abs(best)) best = e; }
    if (best !== null && Math.abs(best) < 0.4) errs.push(best);
  }
  if (errs.length < 5) { $('calib-msg').textContent = 'うまくはかれませんでした（タップが ' + calib.taps.length + ' 回）。「ポン」に合わせて、もういちど！'; return; }
  errs.sort((a, b) => a - b); const med = errs[Math.floor(errs.length / 2)];
  state.offset = Math.max(-500, Math.min(500, Math.round(med * 1000))); store.set('offset', state.offset); state.calibrated = true; store.set('calibrated', true);
  $('calib-msg').textContent = '✓ ズレ ' + state.offset + ' ms をほぞんしました。「もどる」でゲームへ。';
}

/* ================= シェア画像 ================= */
$('btn-share').onclick = async () => {
  const r = lastResult; if (!r) return;
  const c = document.createElement('canvas'); c.width = 1200; c.height = 630; const x = c.getContext('2d');
  const heroImg = $('hero');
  const grad = x.createLinearGradient(0, 0, 1200, 630); grad.addColorStop(0, '#4a2f18'); grad.addColorStop(1, '#150c06');
  x.fillStyle = grad; x.fillRect(0, 0, 1200, 630);
  try {   // 背景：MV（なければ写真）をぼかして敷く
    x.filter = 'blur(' + ((1 - r.clear / 100) * 10 + 6).toFixed(1) + 'px)';
    const src = (hasVideo && mv.readyState >= 2) ? mv : heroImg, sw = src.videoWidth || src.naturalWidth, sh = src.videoHeight || src.naturalHeight, k = Math.max(1200 / sw, 630 / sh);
    x.drawImage(src, (1200 - sw * k) / 2, (630 - sh * k) / 2, sw * k, sh * k); x.filter = 'none';
  } catch (e) { x.filter = 'none'; }
  x.fillStyle = 'rgba(15,8,3,.68)'; x.fillRect(0, 0, 1200, 630);
  try {   // 左：バンドの写真
    x.save(); x.beginPath(); x.roundRect ? x.roundRect(40, 40, 550, 550, 20) : x.rect(40, 40, 550, 550); x.clip();
    x.drawImage(heroImg, 40, 40, 550, 550); x.restore();
    x.strokeStyle = 'rgba(243,180,90,.6)'; x.lineWidth = 3; x.beginPath(); x.roundRect ? x.roundRect(40, 40, 550, 550, 20) : x.rect(40, 40, 550, 550); x.stroke();
  } catch (e) {}
  const X0 = 640; x.textAlign = 'left';
  x.fillStyle = '#f3b45a'; x.font = '700 34px sans-serif'; x.fillText(CONFIG.ARTIST + ' / ' + CONFIG.SONG_TITLE, X0, 90);
  x.fillStyle = '#fff4dc'; x.font = '600 28px sans-serif'; x.fillText(DIFFS[r.diff].name + ' / ' + PART_NAMES[r.part], X0, 135);
  x.fillStyle = '#f3b45a'; x.font = '800 190px sans-serif'; x.fillText(r.rank, X0, 330);
  x.fillStyle = '#fff4dc'; x.font = '800 70px sans-serif'; x.fillText(String(r.score).padStart(7, '0'), X0 + 150, 300);
  x.font = '600 28px sans-serif'; x.fillText('PERFECT ' + r.cnt.P + '  GOOD ' + r.cnt.G + '  MISS ' + r.cnt.M, X0, 400);
  x.fillText('MAX COMBO ' + r.maxCombo, X0, 445); x.fillText('MVクッキリ度 ' + r.clear + '%', X0, 490);
  if (r.fc) { x.fillStyle = '#ffe08a'; x.font = '800 40px sans-serif'; x.fillText('FULL COMBO!', X0, 550); }
  x.fillStyle = 'rgba(255,244,220,.75)'; x.font = '500 24px sans-serif'; x.textAlign = 'right'; x.fillText('#WOODWORK', 1160, 595);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  const file = new File([blob], 'woodwork-result.png', { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: CONFIG.ARTIST + ' ' + CONFIG.SONG_TITLE + ' ' + r.rank + ' ' + r.score + ' #WOODWORK' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const url = URL.createObjectURL(blob);
  $('img-out').src = url; show('s-result'); $('img-overlay').classList.add('on');
};
$('img-close').onclick = () => $('img-overlay').classList.remove('on');

/* ================= 初期化 ================= */
$('t-song').textContent = CONFIG.SONG_TITLE; $('t-artist').textContent = CONFIG.ARTIST;
document.title = CONFIG.ARTIST + ' ' + CONFIG.SONG_TITLE + ' リズムゲーム';
if (CONFIG.LINK_URL) { const l = $('r-link'); l.href = CONFIG.LINK_URL; l.textContent = CONFIG.LINK_LABEL; l.hidden = false; }
window.__ww = { loadSE, get SE() { return SE; }, drumHit, calib, state, get G() { return G; }, startGame, DIFFS, SECTIONS, now: () => (G ? songNow() : null), lanesGeom };
})();
