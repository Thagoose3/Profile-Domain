// Thagoose v2 — all client behaviour, no libraries.
import { initParticles } from "./gl.js?v=2a178b8f";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = matchMedia("(pointer: fine)").matches;
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
const lang = () => root.dataset.lang || "th";
const t = (th, en) => (lang() === "th" ? th : en);
let particles = null;

/* ================= Theme & language ================= */
function setTheme(theme) {
  root.dataset.theme = theme;
  store.set("theme", theme);
  particles?.setTheme(theme === "light");
}
/* ---- Ink-splash theme switch ----
   The new theme spreads out from the toggle like a drop of ink: a View
   Transition whose new snapshot is masked by a random splatter SVG that
   scales up from the click point. Falls back to an instant switch. */
function inkSplatter() {
  const rnd = Math.random;
  const pts = [];
  const N = 72;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    let r = 44 + rnd() * 6;
    if (rnd() < 0.18) r += 10 + rnd() * 26; // spikes
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  // smooth closed path through the points (quadratic midpoints)
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  let d = `M${mid(pts[N - 1], pts[0]).join(" ")}`;
  for (let i = 0; i < N; i++) {
    const p = pts[i], m = mid(p, pts[(i + 1) % N]);
    d += ` Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  // lumpy body: a few overlapping lobes so the silhouette isn't a circle
  let lobes = "";
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2, r = 18 + rnd() * 20, s = 16 + rnd() * 14;
    lobes += `<circle cx="${(Math.cos(a) * r).toFixed(1)}" cy="${(Math.sin(a) * r).toFixed(1)}" r="${s.toFixed(1)}"/>`;
  }
  let drops = "";
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2, r = 50 + rnd() * 46, s = 0.8 + rnd() * 5.5;
    drops += `<circle cx="${(Math.cos(a) * r).toFixed(1)}" cy="${(Math.sin(a) * r).toFixed(1)}" r="${s.toFixed(1)}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200"><filter id="r" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="3" seed="${(rnd() * 99) | 0}"/><feDisplacementMap in="SourceGraphic" scale="15"/></filter><g filter="url(#r)" fill="#000"><path d="${d}Z"/>${lobes}${drops}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
const PAPER = { dark: "#07090d", light: "#f1f0ec" };
const INK_MS = 1900;
const INK_EASE = "cubic-bezier(.5,.05,.3,1)";
let inkBusy = false;

function inkGeometry(e) {
  const src = e?.currentTarget?.getBoundingClientRect ? e.currentTarget : $("[data-theme-toggle]");
  const r = src ? src.getBoundingClientRect() : { left: innerWidth - 40, top: 40, width: 0, height: 0 };
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  // blob body is ~45/200 of the image; 6.5× leaves margin for the rough edge,
  // so no specks of the old theme are left in the corners to pop at the end
  const size = far * 6.5;
  return {
    maskSize: ["0px 0px", `${size}px ${size}px`],
    maskPosition: [`${x}px ${y}px`, `${x - size / 2}px ${y - size / 2}px`],
    webkitMaskSize: ["0px 0px", `${size}px ${size}px`],
    webkitMaskPosition: [`${x}px ${y}px`, `${x - size / 2}px ${y - size / 2}px`],
  };
}

// Path 1: View Transition — the real new page is revealed through the ink.
function inkViewTransition(next, frames, mask) {
  root.style.setProperty("--ink-mask", mask);
  root.classList.add("theme-swap");
  const tr = document.startViewTransition(() => setTheme(next));
  tr.finished.finally(() => root.classList.remove("theme-swap"));
  return tr.ready.then(() =>
    root.animate(frames, { duration: INK_MS, easing: INK_EASE, fill: "forwards", pseudoElement: "::view-transition-new(root)" }).finished
  );
}

// Path 2: works everywhere — an ink layer in the new theme's colour floods
// the screen, the theme flips underneath, then the layer fades away.
function inkOverlay(next, frames, mask) {
  const ink = document.createElement("div");
  ink.setAttribute("aria-hidden", "true");
  ink.style.cssText = `position:fixed;inset:0;z-index:95;pointer-events:none;background:${PAPER[next]};` +
    `-webkit-mask-image:${mask};mask-image:${mask};-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;` +
    `-webkit-mask-size:0 0;mask-size:0 0;`;
  document.body.appendChild(ink);
  const a = ink.animate(frames, { duration: INK_MS, easing: INK_EASE, fill: "forwards" });
  // flip the theme under the ink once it covers most of the screen, and let
  // the new page show through while the ink is still spreading (no blank frame)
  const flipAt = INK_MS * 0.45;
  const flip = new Promise((res) => setTimeout(res, flipAt)).then(() => {
    root.classList.add("theme-swap");
    setTheme(next);
    requestAnimationFrame(() => root.classList.remove("theme-swap"));
    return ink.animate({ opacity: [1, 0] }, { duration: INK_MS - flipAt + 250, easing: "ease-in", fill: "forwards" }).finished;
  });
  return Promise.all([a.finished, flip]).finally(() => ink.remove());
}

function toggleTheme(e) {
  if (inkBusy) return;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  const frames = inkGeometry(e);
  const mask = inkSplatter();
  inkBusy = true;
  let run;
  try {
    run = document.startViewTransition ? inkViewTransition(next, frames, mask) : inkOverlay(next, frames, mask);
  } catch {
    run = inkOverlay(next, frames, mask);
  }
  Promise.resolve(run)
    .catch(() => { if (root.dataset.theme !== next) return inkOverlay(next, frames, mask); })
    .finally(() => { inkBusy = false; if (root.dataset.theme !== next) setTheme(next); });
}
function setLang(l) {
  root.dataset.lang = l;
  root.lang = l;
  store.set("lang", l);
  $$("[data-lang-btn]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.langBtn === l)));
  renderRepos();
  renderPalette();
  requestAnimationFrame(measureRail);
}
$$("[data-theme-toggle]").forEach((b) => b.addEventListener("click", toggleTheme));

/* ================= Christmas mode ================= */
// <html data-festive="on|off"> is decided before paint in Layout.astro
// (auto 1 Dec – 6 Jan Bangkok). Here: the ❄ toggle, snowfall and lights.
const festiveOn = () => root.dataset.festive === "on";
const snow = (() => {
  const cv = $("#snow");
  if (!cv) return { start() {}, stop() {} };
  const ctx = cv.getContext("2d");
  let flakes = [], raf = 0, w = 0, h = 0, dpr = 1, wind = 0, windT = 0, lastX = null;
  function size() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(160, (w * h) / 9000));
    while (flakes.length < n) flakes.push(make(true));
    flakes.length = n;
  }
  function make(anywhere) {
    const z = Math.random(); // depth: 0 far … 1 near
    return {
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : -10,
      r: 0.8 + z * 2.6,
      vy: 0.35 + z * 1.1,
      sway: Math.random() * Math.PI * 2,
      sw: 0.004 + Math.random() * 0.012,
      a: 0.35 + z * 0.55,
    };
  }
  addEventListener("pointermove", (e) => {
    if (lastX !== null) windT = Math.max(-3, Math.min(3, (e.clientX - lastX) * 0.08));
    lastX = e.clientX;
  });
  function frame() {
    raf = requestAnimationFrame(frame);
    wind += (windT - wind) * 0.03;
    windT *= 0.96;
    const light = root.dataset.theme === "light";
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = light ? "rgba(110,140,170,1)" : "rgba(255,255,255,1)";
    for (const f of flakes) {
      f.sway += f.sw;
      f.x += Math.sin(f.sway) * 0.4 + wind * (0.4 + f.r / 3);
      f.y += f.vy;
      if (f.y > h + 8) Object.assign(f, make(false));
      if (f.x > w + 8) f.x = -8; else if (f.x < -8) f.x = w + 8;
      ctx.globalAlpha = f.a * (light ? 0.7 : 1);
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  addEventListener("resize", () => raf && size());
  document.addEventListener("visibilitychange", () => {
    if (!festiveOn()) return;
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) frame();
  });
  return {
    start() { if (raf) return; size(); frame(); },
    stop() { cancelAnimationFrame(raf); raf = 0; ctx.clearRect(0, 0, w, h); },
  };
})();
function placeLights() {
  const lights = $(".xmas-lights"), nav = $("#nav");
  if (lights && nav) lights.style.top = `${nav.offsetHeight - 6}px`;
}
function setFestive(on, save) {
  root.dataset.festive = on ? "on" : "off";
  if (save) store.set("festive", `${on ? "on" : "off"}:${root.dataset.festiveKey || ""}`);
  $$("[data-festive-toggle]").forEach((b) => b.setAttribute("aria-pressed", String(on)));
  particles?.setFestive?.(on);
  on ? snow.start() : snow.stop();
  placeLights();
  requestAnimationFrame(measureRail);
}
const toggleFestive = () => {
  const on = !festiveOn();
  setFestive(on, true);
  toast(on ? t("🎄 เปิดโหมดคริสต์มาส", "🎄 Christmas mode on") : t("ปิดโหมดคริสต์มาส", "Christmas mode off"));
};
$$("[data-festive-toggle]").forEach((b) => b.addEventListener("click", toggleFestive));
addEventListener("resize", placeLights);
$$("[data-lang-btn]").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.langBtn)));

/* ================= Toast / email / honk ================= */
let toastTimer;
function toast(msg) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.dataset.show = "true";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.dataset.show = "false"), 1800);
}
async function copyEmail() {
  const email = root.dataset.email;
  try {
    await navigator.clipboard.writeText(email);
    toast(t("คัดลอกอีเมลแล้ว", "Email copied"));
  } catch {
    location.href = `mailto:${email}`;
  }
}
$$("[data-copy-email]").forEach((b) => b.addEventListener("click", copyEmail));

let audio;
function honk() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain(), n = audio.currentTime;
    o.type = "sawtooth";
    o.frequency.setValueAtTime(420, n);
    o.frequency.exponentialRampToValueAtTime(260, n + 0.22);
    g.gain.setValueAtTime(0.0001, n);
    g.gain.exponentialRampToValueAtTime(0.18, n + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, n + 0.26);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(n + 0.28);
  } catch {}
  toast("HONK!");
  particles?.scatter();
  setTimeout(() => particles?.assemble(), 700);
}

/* ================= Reveals ================= */
const io = new IntersectionObserver(
  (entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("is-in"); $$(".mask-reveal", en.target).forEach((c) => c.classList.add("is-in")); io.unobserve(en.target); } }),
  { threshold: 0.15, rootMargin: "0px 0px -8% 0px" }
);
function armReveals() {
  $$(".reveal, .reveal-group, .split:not(.intro-split), .line-grow:not([data-intro])").forEach((el) => io.observe(el));
}

/* ================= Preloader → intro ================= */
function intro() {
  $$("[data-intro], .intro-split").forEach((el) => el.classList.add("is-in"));
  particles?.assemble();
  armReveals();
}
function runPreloader() {
  const pre = $("#preloader");
  if (!pre || reduced || sessionStorage.getItem("seen-preloader")) {
    pre?.remove();
    intro();
    return;
  }
  const count = $("[data-count]", pre);
  const start = performance.now();
  const dur = 1700;
  (function step(now) {
    const p = clamp((now - start) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    count.textContent = String(Math.round(e * 100)).padStart(3, "0");
    pre.style.setProperty("--p", e);
    if (p < 1) return requestAnimationFrame(step);
    setTimeout(() => {
      pre.classList.add("is-done");
      setTimeout(intro, 350);
      setTimeout(() => pre.remove(), 1200);
      try { sessionStorage.setItem("seen-preloader", "1"); } catch {}
    }, 220);
  })(start);
}

/* ================= Scroll-driven effects ================= */
const hero = $("[data-hero]");
const nav = $("#nav");
const progress = $("#progress");
const fill = $$("[data-fill]");
const marquee = $("[data-marquee]");
const rail = $("[data-rail]");
const track = $("[data-rail-track]");
const railBar = $("[data-rail-bar]");
const railCount = $("[data-rail-count]");
const railCards = track ? $$("[data-project]", track) : [];
let railDist = 0, railX = 0, railTarget = 0;
let lastY = scrollY, velocity = 0, marqueeX = 0;

function measureRail() {
  if (!rail || !track) return;
  railDist = Math.max(0, track.scrollWidth - innerWidth);
  rail.style.height = `${railDist + innerHeight}px`;
}

function onFrame() {
  const y = scrollY;
  const vh = innerHeight;
  velocity = lerp(velocity, y - lastY, 0.12);
  lastY = y;

  // page progress + nav
  const max = document.documentElement.scrollHeight - vh;
  progress?.style.setProperty("--p", max > 0 ? y / max : 0);
  if (nav) nav.dataset.solid = String(y > vh * 0.6);

  // hero: particles explode, content drifts up
  if (hero && particles) particles.setScroll(clamp(y / (vh * 0.9)));

  // manifesto words light up as they pass the middle of the screen
  fill.forEach((el) => {
    const r = el.getBoundingClientRect();
    const p = clamp((vh * 0.78 - r.top) / (r.height + vh * 0.25));
    $$(".fw", el).forEach((w, i, arr) => w.classList.toggle("on", i / arr.length < p));
  });

  // marquee drifts, speeds up and skews with scroll velocity
  if (marquee) {
    marqueeX -= 0.6 + Math.abs(velocity) * 0.35;
    const half = marquee.scrollWidth / 3;
    if (-marqueeX > half) marqueeX += half;
    marquee.style.transform = `translate3d(${marqueeX}px,0,0) skewX(${clamp(-velocity * 0.25, -12, 12)}deg)`;
  }

  // pinned horizontal rail
  if (rail && track) {
    const top = rail.offsetTop;
    const p = railDist ? clamp((y - top) / railDist) : 0;
    railTarget = -p * railDist;
    railX = reduced ? railTarget : lerp(railX, railTarget, 0.1);
    track.style.transform = `translate3d(${railX}px,0,0)`;
    railBar && (railBar.style.transform = `scaleX(${p})`);
    if (railCount && railCards.length) {
      const idx = Math.min(railCards.length - 1, Math.round(p * (railCards.length - 1)));
      railCount.textContent = String(idx + 1).padStart(2, "0");
    }
    // cards lean with movement
    const lean = clamp((railTarget - railX) * 0.02, -8, 8);
    railCards.forEach((c) => { if (!c.matches(":hover")) c.style.transform = `perspective(1200px) rotateY(${lean}deg)`; });
  }

  requestAnimationFrame(onFrame);
}

/* ================= Cursor, magnetic, tilt ================= */
function initPointer() {
  if (!finePointer || reduced) return;
  root.classList.add("has-cursor");
  const dot = $(".cursor-dot"), ring = $(".cursor-ring"), label = $("span", ring);
  let mx = -100, my = -100, rx = -100, ry = -100;
  addEventListener("pointermove", (e) => { mx = e.clientX; my = e.clientY; });
  (function loop() {
    rx = lerp(rx, mx, 0.18); ry = lerp(ry, my, 0.18);
    dot.style.transform = `translate3d(${mx}px,${my}px,0)`;
    ring.style.transform = `translate3d(${rx}px,${ry}px,0)`;
    requestAnimationFrame(loop);
  })();
  document.addEventListener("pointerover", (e) => {
    const big = e.target.closest("[data-cursor]");
    const link = e.target.closest("a,button,[data-cursor-link]");
    ring.classList.toggle("is-big", !!big);
    ring.classList.toggle("is-link", !big && !!link);
    label.textContent = big ? big.dataset.cursor : "";
  });

  $$("[data-magnetic]").forEach((el) => {
    el.addEventListener("pointermove", (e) => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
      el.style.transform = `translate(${x * 0.3}px, ${y * 0.4}px)`;
    });
    el.addEventListener("pointerleave", () => {
      el.style.transition = "transform .6s cubic-bezier(.2,.9,.1,1)";
      el.style.transform = "";
      setTimeout(() => (el.style.transition = ""), 600);
    });
  });

  $$("[data-tilt]").forEach((el) => {
    el.addEventListener("pointermove", (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      el.style.transform = `perspective(1000px) rotateY(${x * 10}deg) rotateX(${-y * 8}deg) translateZ(10px)`;
    });
    el.addEventListener("pointerleave", () => (el.style.transform = ""));
  });
}

/* ================= Text scramble on hover ================= */
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=<>/";
function scramble(el) {
  const target = el.querySelector(`[lang="${lang()}"]`) || el;
  if (target.dataset.busy || lang() === "th" && target !== el) return; // Thai glyphs don't scramble nicely
  const final = target.textContent;
  target.dataset.busy = "1";
  let frame = 0;
  const total = 14;
  (function step() {
    target.textContent = [...final].map((ch, i) => (ch === " " || i < (frame / total) * final.length ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("");
    if (++frame <= total) requestAnimationFrame(step);
    else { target.textContent = final; delete target.dataset.busy; }
  })();
}
if (!reduced) $$("[data-scramble]").forEach((el) => {
  const host = el.closest("a,button") || el;
  host.addEventListener("pointerenter", () => scramble(el));
});

/* ================= Hero HUD ================= */
(function hud() {
  const hx = $("[data-hud-x]"), hy = $("[data-hud-y]"), fps = $("[data-fps]");
  if (!hx) return;
  addEventListener("pointermove", (e) => {
    hx.textContent = (e.clientX / innerWidth).toFixed(3);
    hy.textContent = (e.clientY / innerHeight).toFixed(3);
  });
  let frames = 0, last = performance.now();
  (function loop(now) {
    frames++;
    if (now - last > 500) { fps.textContent = Math.round((frames * 1000) / (now - last)); frames = 0; last = now; }
    requestAnimationFrame(loop);
  })(last);
})();

/* ================= Clock ================= */
function tick() {
  const tz = root.dataset.tz || "Asia/Bangkok";
  const now = new Date();
  const time = now.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const hour = Number(now.toLocaleString("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }));
  $$("[data-clock]").forEach((el) => (el.textContent = time));
  const awake = hour >= 8 && hour < 24;
  $$("[data-awake]").forEach((el) => (el.textContent = awake ? t("น่าจะยังตื่นอยู่", "probably awake") : t("น่าจะหลับอยู่", "probably asleep")));
}

/* ================= GitHub feed ================= */
let repos = null;
function timeAgo(date) {
  const s = (Date.now() - new Date(date)) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang(), { numeric: "auto" });
  for (const [u, sec] of [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]])
    if (s >= sec) return rtf.format(-Math.floor(s / sec), u);
  return rtf.format(0, "minute");
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function renderRepos() {
  const list = $("#repo-list");
  if (!list || !repos) return;
  list.innerHTML = repos.slice(0, 5).map((r) => `
    <a href="${esc(r.html_url)}" target="_blank" rel="noopener" data-cursor-link class="group flex items-baseline gap-4 border-b border-line py-3 last:border-0">
      <span class="font-medium transition group-hover:text-beak">${esc(r.name)}</span>
      <span class="hidden min-w-0 flex-1 truncate text-sm text-muted sm:block">${r.description ? esc(r.description) : ""}</span>
      <span class="ml-auto shrink-0 text-xs text-muted">${timeAgo(r.pushed_at)}</span>
    </a>`).join("");
}
async function loadRepos() {
  const list = $("#repo-list");
  if (!list) return;
  const user = root.dataset.github;
  try {
    const c = JSON.parse(sessionStorage.getItem("repos") || "null");
    if (c && Date.now() - c.at < 600000) repos = c.data;
  } catch {}
  if (!repos) {
    try {
      const res = await fetch(`https://api.github.com/users/${user}/repos?sort=pushed&per_page=100`);
      if (!res.ok) throw new Error(res.status);
      repos = (await res.json()).filter((r) => !r.fork && r.name.toLowerCase() !== user.toLowerCase());
      try { sessionStorage.setItem("repos", JSON.stringify({ at: Date.now(), data: repos })); } catch {}
    } catch {
      list.innerHTML = `<p class="text-sm text-muted">${t("โหลดข้อมูลจาก GitHub ไม่สำเร็จ", "Couldn't reach GitHub right now.")}</p>`;
      return;
    }
  }
  $$("[data-repo-count]").forEach((el) => (el.textContent = repos.length));
  $$("[data-star-count]").forEach((el) => (el.textContent = repos.reduce((a, r) => a + r.stargazers_count, 0)));
  renderRepos();
}

/* ================= Roaming Chibi Mochi Goose ================= */
let goosePet = null;
function initGoosePet() {
  const wrap = $("#goose-pet");
  if (!wrap) return null;
  const hit = $("[data-goose-hit]", wrap);
  const sprite = $("[data-goose-sprite]", wrap);
  const bubble = $("[data-goose-bubble]", wrap);
  const body = $("[data-g-body]", wrap);
  const wing = $("[data-g-wing]", wrap);
  const beak = $("[data-g-beak]", wrap);
  const sprout = $("[data-g-sprout]", wrap);
  const legF = $("[data-g-legf]", wrap);
  const legB = $("[data-g-legb]", wrap);
  const eyeOpen = $('[data-g-eye="open"]', wrap);
  const eyeWink = $('[data-g-eye="wink"]', wrap);
  const eyeSleep = $('[data-g-eye="sleep"]', wrap);
  const brow = $("[data-g-brow]", wrap);

  const QUOTES_TH = [
    "ก๊าบบ~ ♪",
    "จ้างมนุษย์ผมได้นะ!",
    "ลองกด Ctrl+K สิ!",
    "ห่านไม่เคยหลับ!",
    "อุ้มหนูได้นะ~",
    "มีขนมปังมั้ย?",
    "ดับเบิลคลิก = ซิ่ง!",
  ];
  const QUOTES_EN = [
    "HONK~ ♪",
    "Hire my human!",
    "Try Ctrl+K!",
    "Peace? Never.",
    "Drag me around!",
    "Got bread?",
    "Double-click = zoomies!",
  ];

  const size = () => (innerWidth <= 640 ? 52 : 64);
  let hidden = store.get("goose-hidden") === "1";
  wrap.dataset.hidden = String(hidden);

  let x = Math.min(innerWidth - 96, Math.max(24, innerWidth * 0.14));
  let y = 0; // <= 0 (pixels above bottom baseline)
  let vy = 0;
  let dir = 1;
  let squash = 0;
  let mode = "walk"; // walk | pause | sleep
  let modeUntil = performance.now() + 3800;
  let chaseUntil = 0;
  let honkUntil = 0;
  let blinkUntil = 0;
  let nextBlink = performance.now() + 2600;
  let bubbleTimer = 0;
  let lastActivity = performance.now();
  let pointerX = innerWidth * 0.5;
  let pointerY = innerHeight * 0.5;

  let dragging = false;
  let downX = 0, downY = 0, dragOffX = 0, dragOffY = 0, moved = false;
  let lastClickAt = 0;

  function mochiHonk(pitch = 480) {
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain(), n = audio.currentTime;
      o.type = "triangle";
      o.frequency.setValueAtTime(pitch, n);
      o.frequency.exponentialRampToValueAtTime(pitch * 1.18, n + 0.05);
      o.frequency.exponentialRampToValueAtTime(pitch * 0.66, n + 0.22);
      g.gain.setValueAtTime(0.0001, n);
      g.gain.exponentialRampToValueAtTime(0.16, n + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, n + 0.24);
      o.connect(g).connect(audio.destination);
      o.start(); o.stop(n + 0.26);
    } catch {}
  }

  function say(msg, ms = 1900) {
    if (!bubble) return;
    bubble.textContent = msg;
    const w = size();
    const shift = x < 68 ? 68 - x : x > innerWidth - w - 68 ? -(x - (innerWidth - w - 68)) : 0;
    bubble.style.setProperty("--bx", `${shift.toFixed(0)}px`);
    bubble.dataset.show = "true";
    clearTimeout(bubbleTimer);
    if (ms > 0) bubbleTimer = setTimeout(() => { if (mode !== "sleep") bubble.dataset.show = "false"; }, ms);
  }

  function wake() {
    lastActivity = performance.now();
    if (mode === "sleep") {
      mode = "pause";
      modeUntil = lastActivity + 1200;
      wrap.dataset.sleep = "false";
      bubble.dataset.show = "false";
    }
  }

  function petHonk(customQuote) {
    const now = performance.now();
    wake();
    honkUntil = now + 680;
    vy = Math.min(vy, -330);
    squash = -0.18;
    mochiHonk(470 + Math.random() * 60);
    if (scrollY < innerHeight * 0.55) {
      particles?.scatter();
      setTimeout(() => particles?.assemble(), 650);
    }
    const pool = lang() === "th" ? QUOTES_TH : QUOTES_EN;
    say(customQuote || pool[(Math.random() * pool.length) | 0], 2000);
  }

  function zoomies() {
    if (hidden) setHidden(false);
    const now = performance.now();
    wake();
    chaseUntil = now + 5500;
    honkUntil = now + 650;
    vy = -360;
    squash = -0.2;
    mochiHonk(560);
    say(t("ก๊าบซิ่ง!! ⚡", "ZOOMIES!! ⚡"), 2400);
  }

  function setHidden(v) {
    hidden = v;
    wrap.dataset.hidden = String(hidden);
    store.set("goose-hidden", hidden ? "1" : "0");
    if (!hidden) {
      wake();
      y = -140;
      vy = 0;
      say(t("มาแล้วก๊าบ~ ♪", "I'm baaack~ ♪"), 2000);
      mochiHonk(500);
    } else {
      toast(t("เก็บน้องห่านเข้าเล้าแล้ว (เรียกคืนได้ใน Ctrl+K)", "Goose sent to bed (summon via Ctrl+K)"));
    }
  }

  addEventListener("pointermove", (e) => {
    pointerX = e.clientX;
    pointerY = e.clientY;
    lastActivity = performance.now();
    if (mode === "sleep" && Math.hypot(pointerX - (x + size() / 2), pointerY - (innerHeight - 36)) < 90) {
      wake();
      vy = -180;
      say(t("หืออ? 👀", "Huh? 👀"), 1300);
    }
  }, { passive: true });
  addEventListener("scroll", () => { lastActivity = performance.now(); if (mode === "sleep" && Math.abs(velocity) > 8) wake(); }, { passive: true });
  addEventListener("resize", () => { x = clamp(x, 14, Math.max(14, innerWidth - size() - 14)); });

  hit.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    wake();
    downX = e.clientX;
    downY = e.clientY;
    moved = false;
    dragging = false;
    dragOffX = e.clientX - x;
    const baseBottom = innerHeight - 6 - size();
    dragOffY = e.clientY - (baseBottom + y);
    try { hit.setPointerCapture(e.pointerId); } catch {}
  });

  hit.addEventListener("pointermove", (e) => {
    if (!hit.hasPointerCapture?.(e.pointerId)) return;
    if (!moved && Math.hypot(e.clientX - downX, e.clientY - downY) > 6) {
      moved = true;
      dragging = true;
      wrap.dataset.drag = "true";
      say(t("ปล่อยน้าา! ><", "Put me down! ><"), 0);
      mochiHonk(540);
    }
    if (dragging) {
      const w = size();
      const nx = clamp(e.clientX - dragOffX, 8, Math.max(8, innerWidth - w - 8));
      if (Math.abs(nx - x) > 0.6) dir = nx > x ? 1 : -1;
      x = nx;
      const baseBottom = innerHeight - 6 - w;
      y = clamp(e.clientY - dragOffY - baseBottom, -(innerHeight - w - 20), 0);
      vy = 0;
    }
  });

  function endPointer(e) {
    if (hit.hasPointerCapture?.(e.pointerId)) {
      try { hit.releasePointerCapture(e.pointerId); } catch {}
    }
    if (dragging) {
      dragging = false;
      wrap.dataset.drag = "false";
      bubble.dataset.show = "false";
      vy = 40;
      return;
    }
    if (!moved) {
      const now = performance.now();
      if (now - lastClickAt < 420) {
        lastClickAt = 0;
        zoomies();
      } else {
        lastClickAt = now;
        petHonk();
      }
    }
  }
  hit.addEventListener("pointerup", endPointer);
  hit.addEventListener("pointercancel", endPointer);

  let prev = performance.now();
  (function loop(now) {
    const dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;

    if (!hidden) {
      const w = size();
      const minX = 16;
      const maxX = Math.max(16, innerWidth - w - 16);
      const isChase = now < chaseUntil && !dragging;
      const isHonk = now < honkUntil;

      wrap.dataset.chase = String(isChase);

      // Auto-sleep after 24s of user inactivity
      if (!dragging && !isChase && !isHonk && y === 0 && now - lastActivity > 24000) {
        if (mode !== "sleep") {
          mode = "sleep";
          wrap.dataset.sleep = "true";
          say("Zzz…", 0);
        }
      }

      // Autonomous walk / pause state machine
      if (!dragging && mode !== "sleep") {
        if (isChase) {
          const target = finePointer ? clamp(pointerX - w / 2, minX, maxX) : (dir > 0 ? maxX : minX);
          const dx = target - x;
          if (Math.abs(dx) > 8) {
            dir = dx > 0 ? 1 : -1;
            x += dir * (reduced ? 90 : 225) * dt;
          } else if (!finePointer) {
            dir *= -1;
          }
        } else if (now > modeUntil) {
          if (mode === "walk") {
            mode = "pause";
            modeUntil = now + 1300 + Math.random() * 2000;
            // Glance toward nearby pointer
            if (finePointer && Math.abs(pointerX - (x + w / 2)) < 260) {
              dir = pointerX > x + w / 2 ? 1 : -1;
            }
          } else {
            mode = "walk";
            if (Math.random() < 0.35) dir *= -1;
            modeUntil = now + 3200 + Math.random() * 3800;
          }
        } else if (mode === "walk") {
          const scrollBoost = Math.min(60, Math.abs(velocity) * 1.4);
          x += dir * ((reduced ? 22 : 44) + scrollBoost) * dt;
          if (x <= minX) { x = minX; dir = 1; }
          if (x >= maxX) { x = maxX; dir = -1; }
        }
      }

      // Vertical gravity & squishy Mochi landing
      if (!dragging && (y < 0 || vy !== 0)) {
        vy += 1750 * dt;
        y += vy * dt;
        if (y >= 0) {
          y = 0;
          if (vy > 200) {
            squash = Math.min(0.32, vy / 1350);
            vy = -vy * 0.22;
            if (Math.abs(vy) < 55) vy = 0;
          } else {
            squash = Math.max(squash, 0.12);
            vy = 0;
          }
        }
      }
      squash = lerp(squash, 0, 0.16);

      // Blinking timer
      if (now > nextBlink) {
        blinkUntil = now + 150;
        nextBlink = now + 2600 + Math.random() * 3400;
      }
      const isSleeping = mode === "sleep";
      const isWink = dragging || isHonk;
      const isBlink = !isSleeping && !isWink && now < blinkUntil;

      eyeOpen?.classList.toggle("hidden", isSleeping || isWink || isBlink);
      eyeWink?.classList.toggle("hidden", !isWink);
      eyeSleep?.classList.toggle("hidden", !isSleeping && !isBlink);
      brow?.classList.toggle("hidden", !isChase);

      // Limb & body procedural animation
      const moving = !dragging && !isSleeping && (isChase || mode === "walk" || Math.abs(velocity) > 12);
      const tSec = now * 0.001;
      const freq = dragging ? 26 : isChase ? 22 : 9.5;
      const stride = (moving || dragging) && !reduced ? Math.sin(tSec * freq) : 0;
      const breath = isSleeping ? Math.sin(tSec * 2.2) * 0.035 : 0;

      const bob = dragging ? Math.sin(tSec * 14) * 2 : isSleeping ? 2.5 : moving ? -Math.abs(stride) * (isChase ? 3.6 : 2.1) : Math.sin(tSec * 2.6) * 0.7;
      const tilt = dragging ? stride * 7 : isSleeping ? 5 : isChase ? 12 : isHonk ? -9 : moving ? stride * 3.2 : 0;
      const wingRot = dragging || isHonk ? Math.sin(tSec * 30) * 28 - 18 : isChase ? Math.sin(tSec * 24) * 18 - 10 : Math.abs(velocity) > 20 ? Math.sin(tSec * 20) * 14 - 8 : 0;
      const sproutRot = -tilt * 0.7 + (moving ? Math.sin(tSec * freq + 1) * 8 : 0);
      const beakScale = isHonk ? 1.16 : 1;

      wrap.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      const sx = dir * (1 + squash - breath * 0.5);
      const sy = 1 - squash * 0.82 + breath;
      sprite.style.transform = `scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      if (body) body.style.transform = `translateY(${bob.toFixed(1)}px) rotate(${tilt.toFixed(1)}deg)`;
      if (wing) wing.style.transform = `rotate(${wingRot.toFixed(1)}deg)`;
      if (sprout) sprout.style.transform = `rotate(${sproutRot.toFixed(1)}deg)`;
      if (beak) beak.style.transform = `scale(${beakScale})`;
      if (legF) legF.style.transform = isSleeping ? "translateY(-2.5px)" : `rotate(${(stride * (dragging ? 36 : isChase ? 34 : 22)).toFixed(1)}deg)`;
      if (legB) legB.style.transform = isSleeping ? "translateY(-2.5px)" : `rotate(${(-stride * (dragging ? 36 : isChase ? 34 : 22)).toFixed(1)}deg)`;
    }

    requestAnimationFrame(loop);
  })(prev);

  return {
    isHidden: () => hidden,
    toggle: () => setHidden(!hidden),
    zoomies,
    honk: petHonk,
  };
}

/* ================= Command palette ================= */
const palette = $("#palette"), pInput = $("#palette-input"), pList = $("#palette-list");
let pItems = [], pIndex = 0;
function commands() {
  const go = (id) => () => $(id)?.scrollIntoView({ behavior: "smooth" });
  const g1 = t("ไปที่", "Go to"), g2 = t("เปิดแอป", "Open app"), g3 = t("คำสั่ง", "Actions");
  const extra = goosePet ? [
    { group: g3, label: t("สั่งน้องห่านวิ่งซิ่ง!", "Goose zoomies!"), icon: "⚡", run: () => goosePet.zoomies() },
    { group: g3, label: goosePet.isHidden() ? t("เรียกน้องห่านออกมาเดิน", "Summon roaming goose") : t("เก็บน้องห่านเข้าเล้า", "Send goose to bed"), icon: "🌱", run: () => goosePet.toggle() },
  ] : [];
  return [
    { group: g1, label: t("ผลงาน", "Work"), icon: "II", run: go("#work") },
    { group: g1, label: t("เรื่องราว", "Story"), icon: "III", run: go("#about") },
    { group: g1, label: t("ติดต่อ", "Contact"), icon: "IV", run: go("#contact") },
    ...$$("[data-project]").map((el) => ({ group: g2, label: el.dataset.title, icon: el.dataset.icon, run: () => window.open(el.dataset.live, "_blank") })),
    { group: g3, label: t("สลับโหมดมืด/สว่าง", "Toggle dark / light"), icon: "◐", run: toggleTheme },
    { group: g3, label: festiveOn() ? t("ปิดโหมดคริสต์มาส", "Turn off Christmas mode") : t("เปิดโหมดคริสต์มาส", "Turn on Christmas mode"), icon: "❄", run: toggleFestive },
    { group: g3, label: lang() === "th" ? "Switch to English" : "เปลี่ยนเป็นภาษาไทย", icon: "文", run: () => setLang(lang() === "th" ? "en" : "th") },
    { group: g3, label: t("คัดลอกอีเมล", "Copy email"), icon: "@", run: copyEmail },
    { group: g3, label: "Honk!", icon: "🪿", run: () => { honk(); goosePet && !goosePet.isHidden() && goosePet.honk("HONK!!"); } },
    ...extra,
  ];
}
function renderPalette() {
  if (!pList) return;
  const q = (pInput.value || "").trim().toLowerCase();
  pItems = commands().filter((c) => !q || c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q));
  pIndex = Math.min(pIndex, Math.max(0, pItems.length - 1));
  let last = "";
  pList.innerHTML = pItems.length
    ? pItems.map((c, i) => {
        const head = c.group !== last ? `<li class="label px-3 pt-4 pb-2" role="presentation">${(last = c.group)}</li>` : "";
        return `${head}<li role="option" id="p-${i}" data-i="${i}" aria-selected="${i === pIndex}" class="palette-item flex cursor-pointer items-center gap-4 px-3 py-2.5"><span class="grid size-7 place-items-center border border-line font-mono text-xs text-beak">${c.icon}</span><span class="text-base">${c.label}</span></li>`;
      }).join("")
    : `<li class="px-3 py-6 text-center text-sm text-muted">${t("ไม่พบคำสั่ง", "No results")}</li>`;
  pInput.setAttribute("aria-activedescendant", `p-${pIndex}`);
}
function openPalette() {
  pInput.value = ""; pIndex = 0; renderPalette();
  palette.showModal(); pInput.focus();
}
function runPalette(i) { const c = pItems[i]; if (!c) return; palette.close(); c.run(); }
if (palette) {
  $$("[data-palette-open]").forEach((b) => b.addEventListener("click", openPalette));
  pInput.addEventListener("input", () => { pIndex = 0; renderPalette(); });
  pInput.addEventListener("keydown", (e) => {
    const n = pItems.length || 1;
    if (e.key === "ArrowDown") { e.preventDefault(); pIndex = (pIndex + 1) % n; renderPalette(); $(`#p-${pIndex}`)?.scrollIntoView({ block: "nearest" }); }
    if (e.key === "ArrowUp") { e.preventDefault(); pIndex = (pIndex - 1 + n) % n; renderPalette(); $(`#p-${pIndex}`)?.scrollIntoView({ block: "nearest" }); }
    if (e.key === "Enter") { e.preventDefault(); runPalette(pIndex); }
  });
  pList.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) runPalette(Number(li.dataset.i)); });
  palette.addEventListener("click", (e) => e.target === palette && palette.close());
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); palette.open ? palette.close() : openPalette(); }
  });
}

/* ================= Smooth anchor scrolling ================= */
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const target = $(a.getAttribute("href"));
  if (!target) return;
  e.preventDefault();
  window.scrollTo({ top: target.offsetTop, behavior: reduced ? "auto" : "smooth" });
});

/* ================= Boot ================= */
goosePet = initGoosePet();
setLang(root.dataset.lang || "th");
$("#year") && ($("#year").textContent = new Date().getFullYear());
tick(); setInterval(tick, 15000);
loadRepos();
measureRail();
addEventListener("resize", measureRail);
addEventListener("load", measureRail);
initPointer();
requestAnimationFrame(onFrame);

const canvas = $("#gl");
if (canvas) {
  initParticles(canvas, { word: "THAGOOSE" })
    .then((p) => {
      particles = p;
      if (!p) throw new Error("no webgl");
      p.setTheme(root.dataset.theme === "light");
      p.setFestive?.(festiveOn());
    })
    .catch(() => $("#gl-fallback")?.classList.remove("hidden"))
    .finally(runPreloader);
} else {
  runPreloader();
}
setFestive(festiveOn(), false);
window.__site = { get particles() { return particles; }, honk };
