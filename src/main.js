import { createStage } from './stage.js';
import { createBowlAudio } from './audio.js';

const $ = (s, r = document) => r.querySelector(s), root = document.documentElement, body = document.body;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const audio = createBowlAudio(); audio.load().catch(() => say('The recording didn’t load. Reload the page to try again.', true));

// ---------- headline: each letter flexes with the rim ----------
const headline = $('.headline'), letters = [];
for (const word of ['Stay until it ends']) { const w = document.createElement('span'); w.className = 'w'; for (const ch of word) { const s = document.createElement('span'); s.textContent = ch === ' ' ? '\u00a0' : ch; w.append(s); letters.push(s); } headline.append(w); }

// ---------- the four measured pairs ----------
const NOTES = [
  { a: 302, b: 305, lobes: 2, text: 'A slow swell, three times a second' },
  { a: 866, b: 875, lobes: 3, text: 'A flutter, nine or ten times a second' },
  { a: 1629, b: 1644, lobes: 4, text: 'A shimmer, too quick to count' },
  { a: 2552, b: 2572, lobes: 5, text: 'The bright edge, gone in a few seconds' },
];
const notes = $('.notes'), all = $('#all'); let solo = null;
const shape = (n, k) => { let d = ''; for (let i = 0; i <= 96; i++) { const t = i / 96 * Math.PI * 2, r = 22 + k * Math.cos(n * t); d += (i ? 'L' : 'M') + (29 + Math.sin(t) * r).toFixed(2) + ' ' + (29 - Math.cos(t) * r).toFixed(2); } return d + 'Z'; };
NOTES.forEach((n, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', 'false');
  b.innerHTML = `<svg viewBox="0 0 58 58" aria-hidden="true"><circle cx="29" cy="29" r="22"/><path d="${shape(n.lobes, 4)}"/></svg><span><b>${n.a} and ${n.b} Hz</b>${n.text}</span>`;
  b.onclick = () => { audio.unlock(); pick(solo === i ? null : i); if (solo !== null) hit(.75); }; n.el = b; n.path = b.querySelector('path'); notes.append(b); });
all.onclick = () => { audio.unlock(); pick(null); hit(.75); notes.firstChild.focus({ preventScroll: true }); };
function pick(i) { solo = i; audio.isolate(i); notes.classList.toggle('solo', i !== null); all.hidden = i === null; NOTES.forEach((n, k) => n.el.setAttribute('aria-pressed', k === i)); }

// ---------- colour: daylight at rest, robe-maroon dusk while it rings ----------
const lin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4), gam = (c) => (c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055);
const lab = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)); const l = Math.cbrt(.4122 * r + .5363 * g + .0514 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b); return [.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s]; };
const rgb = ([L, a, b]) => { const l = (L + .3963 * a + .2158 * b) ** 3, m = (L - .1056 * a - .0639 * b) ** 3, s = (L - .0895 * a - 1.2915 * b) ** 3; return [4.0767 * l - 3.3077 * m + .231 * s, -1.2685 * l + 2.6098 * m - .3413 * s, -.0042 * l - .7034 * m + 1.7076 * s].map((c) => Math.min(1, Math.max(0, c))); };
const DAY = lab('#d3d9da'), DUSK = lab('#27343c'), theme = $('meta[name=theme-color]'); let lastTint = -1;
function tint(k) { if (Math.abs(k - lastTint) < .002) return; lastTint = k; const c = rgb(DAY.map((v, i) => v + (DUSK[i] - v) * k)), Y = .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  const css = `rgb(${c.map((v) => Math.round(gam(v) * 255)).join(' ')})`; root.style.setProperty('--bg', css); root.style.setProperty('--ink', Y > .18 ? (Y > .3 ? '#1c272d' : '#070b0d') : (Y > .1 ? '#fff' : '#e4e9e9')); theme.content = css; }

// ---------- playing ----------
const stage = createStage($('#stage'), { reduced }), pad = $('#hit'), status = $('#status');
let started = 0, statusTimer = 0, sit = null, keyRub = false, press = null, rubbing = false;
function say(t, on) { status.textContent = t; status.classList.toggle('on', on); }
function hit(power) { stage.strike(power, (angle, p) => { audio.strike({ velocity: p, pan: Math.sin(angle) * .35 }); if (!started) started = performance.now(); }); }
const endRub = () => { if (rubbing) audio.rubEnd(); rubbing = false; stage.rub(false); };
const force = (since) => .38 + .62 * Math.min(1, (performance.now() - since) / 800);
let keyHeld = 0;
// Anything that takes the hand away: lost capture, switching tabs, losing focus.
function letGo() { if (rubbing) endRub(); if (press || keyHeld) stage.wind(false); press = null; keyHeld = 0; keyRub = false; stage.hover(false); stage.rest(); }

pad.addEventListener('pointerenter', () => stage.hover(true));
pad.addEventListener('pointerleave', () => { if (!press) { stage.hover(false); stage.rest(); } });
pad.addEventListener('pointerdown', (e) => { if (e.button || sit || press) return; audio.unlock(); const p = stage.locate(e.clientX, e.clientY); if (!p) return; pad.setPointerCapture(e.pointerId); stage.aim(p.angle); stage.hover(true); stage.wind(true); press = { id: e.pointerId, a: p.angle, turned: 0, at: performance.now() }; });
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch') stage.parallax(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
  if (sit || (press ? e.pointerId !== press.id : e.target !== pad)) return; const p = stage.locate(e.clientX, e.clientY); if (!p || p.r < .12) return; stage.aim(p.angle);
  if (press) { let d = p.angle - press.a; d -= Math.PI * 2 * Math.round(d / (Math.PI * 2)); press.a = p.angle; press.turned += d; if (!rubbing && Math.abs(press.turned) > .28) { rubbing = true; stage.rub(true); } }
});
pad.addEventListener('pointerup', (e) => { if (!press || e.pointerId !== press.id) return; const power = force(press.at); press = null; if (rubbing) endRub(); else hit(power); if (e.pointerType === 'touch') stage.hover(false); });
for (const t of ['pointercancel', 'lostpointercapture']) pad.addEventListener(t, (e) => { if (press && e.pointerId === press.id) letGo(); });
pad.addEventListener('click', (e) => { if (e.detail === 0 && !sit) { audio.unlock(); hit(.7); } }); // screen readers and voice control
pad.addEventListener('keydown', (e) => { if (sit) return;
  if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); if (e.repeat || keyHeld) return; audio.unlock(); keyHeld = performance.now(); stage.wind(true); }
  if (e.key === 'ArrowRight') { e.preventDefault(); if (keyRub) return; audio.unlock(); keyRub = rubbing = true; stage.rub(true); } });
pad.addEventListener('keyup', (e) => { if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); if (keyHeld) hit(force(keyHeld)); keyHeld = 0; } if (e.key === 'ArrowRight' && keyRub) { keyRub = false; endRub(); } });
pad.addEventListener('blur', () => { if (keyRub || keyHeld) letGo(); });
addEventListener('blur', letGo); document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); });
const mute = $('#mute'); mute.onclick = () => { audio.unlock(); const m = !audio.getMuted(); audio.setMuted(m); mute.textContent = m ? 'Sound off' : 'Sound on'; mute.setAttribute('aria-pressed', m); };

// ---------- sitting ----------
let lock = null, stir = 0;
const minutes = (m) => (m === 1 ? 'one minute' : m === 3 ? 'three minutes' : 'five minutes');
document.querySelectorAll('.times button').forEach((b) => { b.onclick = async () => { audio.unlock(); pick(null); sit = { min: +b.dataset.min, t0: performance.now(), next: 1.6, from: b }; body.classList.add('sitting'); root.style.overflow = 'hidden'; say('', false); quiet(true); $('#end').focus({ preventScroll: true }); try { lock = await navigator.wakeLock?.request('screen'); } catch {} }; });
const quiet = (on) => { for (const el of [$('main'), $('header'), pad]) el.inert = on; };
function finish(done) { const s = sit; if (!s) return; sit = null; stage.cancel(); quiet(false); body.classList.remove('sitting', 'stir'); root.style.overflow = ''; lock?.release(); lock = null; s.from.focus({ preventScroll: true }); started = 0; if (done) { say(`That was ${minutes(s.min)}.`, true); statusTimer = performance.now() + 9000; } else audio.damp(); }
$('#end').onclick = () => finish(false);
addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(false); });
for (const t of ['pointermove', 'pointerdown', 'keydown']) addEventListener(t, () => { if (sit) { body.classList.add('stir'); stir = performance.now() + 2200; } });

// A timer, not the drawing loop: browsers stop drawing hidden tabs, and a session should carry on there.
setInterval(() => { if (!sit) return; const t = (performance.now() - sit.t0) / 1000, total = sit.min * 60; if (t >= total) return finish(true);
  if (t < sit.next || t > total - 12) return; sit.next = t + 24; const power = .5 + Math.random() * .2;
  if (document.hidden) audio.strike({ velocity: power }); else { stage.aim(.75 + (Math.random() - .5) * .5); hit(power); } }, 200);

// ---------- loop ----------
let last = performance.now(), dusk = 0, view = scrollY / innerHeight, wobble = 0, shownBox = '';
const sections = [...document.querySelectorAll('section')];
const scrollView = () => { const y = scrollY; for (let i = sections.length - 1; i >= 0; i--) { const top = sections[i].offsetTop; if (y >= top) { const next = sections[i + 1]; return next ? i + (y - top) / (next.offsetTop - top) : i; } } return 0; };
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000); last = now;
  view = scrollView(); if ((view < 1.5 || view > 2.5) && solo !== null) pick(null); pad.classList.toggle('circling', view > .5 && view < 1.5);
  if (sit && now > stir) body.classList.remove('stir');
  if (keyRub) stage.aim(stage.angle + .42);
  if (rubbing) { const speed = Math.min(1, Math.abs(stage.spin) / 5); audio.rub(speed); if (!started && speed > .1) started = now; }
  const s = audio.getState(), target = s.ringing ? Math.min(1, s.level * 1.45) : 0;
  dusk += (target - dusk) * (1 - Math.exp(-dt * (target > dusk ? (reduced ? 1.2 : 2.2) : 1.1))); if (dusk < .002) dusk = 0; tint(dusk);

  // how long you stayed
  if (started && !sit) { const sec = Math.floor((now - started) / 1000); if (!s.ringing && now - started > 900 && !rubbing) { say(sec > 3 ? `You stayed ${sec} seconds.` : '', sec > 3); statusTimer = now + 9000; started = 0; } else if (status.classList.contains('on')) { status.classList.remove('on'); } }
  else if (statusTimer && now > statusTimer) { statusTimer = 0; status.classList.remove('on'); }

  const b = stage.frame(dt, { view, sitting: !!sit, dusk, bands: s.bands, level: s.level, flexGain: view > 1.4 && view < 2.6 ? 1 : .4, solo });
  const key = `${b.x | 0},${b.y | 0},${b.w | 0},${b.h | 0}`; if (key !== shownBox) { shownBox = key; pad.style.cssText = `transform:translate(${b.x | 0}px,${b.y | 0}px);width:${b.w | 0}px;height:${b.h | 0}px`; }

  const w = reduced ? 0 : Math.pow(s.bands[0], 1.6); wobble += (w - wobble) * .12;
  if (view < 1 && !sit) { headline.style.visibility = ''; if (wobble > .004) letters.forEach((el, i) => { const x = i / (letters.length - 1) * Math.PI * 2; el.style.fontWeight = Math.round(400 + 130 * wobble * Math.cos(2 * x) * Math.cos(now * .0075)); }); } else headline.style.visibility = 'hidden';
  if (view > 1.4) NOTES.forEach((n, i) => { const v = s.bands[i] ** 1.6; n.path.setAttribute('d', shape(n.lobes, 4 + (reduced ? 0 : v * 6 * Math.cos(now * .001 * [7.5, 10.5, 14, 18][i])))); });
}
const fitNotes = () => stage.fitNotes($('.s-notes .copy').offsetTop); addEventListener('resize', fitNotes); document.fonts.ready.then(fitNotes); fitNotes();
requestAnimationFrame(frame);
if (import.meta.env.DEV) window.__bowl = { stage, audio, hit, pick };
