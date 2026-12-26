import * as THREE from 'three';
import { createBowl, RIM_Y, RIM_R, WATER_R, WATER_Y } from './bowl.js';
import { createWater } from './water.js';
import { createCushion, createMallet, SEAT, HEAD_R } from './props.js';
import { skyGLSL } from './sky.js';

const { damp, lerp, clamp, smoothstep } = THREE.MathUtils;
const RIM_W = SEAT + RIM_Y, TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);

// az, el in degrees; shift is where the bowl sits, as a fraction of the viewport from centre.
const WIDE = [
  { az: 0, el: 19, d: 8.0, ty: .55, x: 0, y: .185 },
  { az: 14, el: 63, d: 6.0, ty: .8, x: .16, y: .02 },
  { az: 10, el: 36, d: 6.5, ty: .62, x: .17, y: .03 },
  { az: 6, el: 15, d: 7.4, ty: .62, x: .15, y: .08 },
  { az: 0, el: 27, d: 6.4, ty: .6, x: 0, y: .02 }, // sitting
];
const TALL = [
  { az: 0, el: 25, d: 6.4, ty: .55, x: -.03, y: .05 },
  { az: 10, el: 60, d: 6.0, ty: .8, x: 0, y: .16 },
  { az: -12, el: 38, d: 7.6, ty: .62, x: 0, y: -.27 },
  { az: 0, el: 20, d: 7.0, ty: .6, x: 0, y: .12 },
  { az: 0, el: 30, d: 6.4, ty: .6, x: 0, y: .02 },
];

export function createStage(canvas, { reduced }) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, .1, 60);

  // reflection probe, redrawn only while the light is changing
  const envU = { uDusk: { value: 0 } }, envScene = new THREE.Scene(), envRig = { pmrem: new THREE.PMREMGenerator(renderer) };
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: envU, toneMapped: false,
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform float uDusk; ${skyGLSL} void main(){ gl_FragColor=vec4(sky(normalize(d),uDusk),1.); }` })));
  let env = null, envAt = -1;
  const relight = (dusk) => { if (Math.abs(dusk - envAt) < .025 && !(dusk === 0 && envAt !== 0)) return; envAt = dusk; envU.uDusk.value = dusk; const old = env; env = envRig.pmrem.fromScene(envScene, 0, .1, 40); scene.environment = env.texture; old?.dispose(); };

  const bowl = createBowl(renderer), water = createWater(renderer), cushion = createCushion(), mallet = createMallet();
  // the GPU can drop everything it was holding; redraw what was only ever painted once
  canvas.addEventListener('webglcontextrestored', () => { envRig.pmrem = new THREE.PMREMGenerator(renderer); env = null; envAt = -1; bowl.repaint(); });
  const group = new THREE.Group(); group.position.y = SEAT; group.add(bowl.mesh, water.mesh); scene.add(group, cushion, mallet);
  bowl.uniforms.uBaseY.value = water.uniforms.uBase.value = SEAT;

  const key = new THREE.DirectionalLight('#fff0da', 2.6); key.position.set(-3.7, 4.4, 2.9); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 7; key.shadow.bias = -.0004; key.shadow.normalBias = .025;
  Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 1, far: 12 }); scene.add(key);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#26323a', opacity: .3 })); shade.receiveShadow = true; scene.add(shade);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { k: { value: 1 } },
    vertexShader: 'varying vec2 p; void main(){ p=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 p; uniform float k; void main(){ float r=length(p); float a=.62*exp(-pow(max(r-.86,0.)*5.2,1.25))+.26*exp(-pow(max(r-.8,0.)*1.5,1.5));
      a+=.16*exp(-dot((p-vec2(.75,-.6))*vec2(.85,1.),(p-vec2(.75,-.6))*vec2(.85,1.))*.8); a*=smoothstep(3.5,2.2,r);
      a+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5)-.5)/255.; gl_FragColor=vec4(.055,.08,.10,a*k); }` })); contact.position.y = .001; scene.add(contact);

  // droplets thrown up at the antinodes by a hard strike
  const ND = 70, dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshPhysicalMaterial({ color: '#dfeaf0', roughness: .04, metalness: 0, envMapIntensity: 1.6 }), ND);
  dropMesh.frustumCulled = false; scene.add(dropMesh); const D = Array.from({ length: ND }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0 })); let di = 0;
  const M = new THREE.Matrix4();
  const spray = (angle, power) => { const n = Math.floor(clamp((power - .6) * 40, 0, 14));
    for (let i = 0; i < n; i++) { const d = D[di++ % ND], lobe = angle + (Math.floor(Math.random() * 4)) * Math.PI / 2 + (Math.random() - .5) * .5, r = WATER_R * (.93 - Math.random() * .12);
      d.on = true; d.s = .005 + Math.random() ** 2 * .014; d.p.set(Math.sin(lobe) * r, SEAT + WATER_Y + .01, Math.cos(lobe) * r); const k = .1 + Math.random() * .5; d.v.set(-Math.sin(lobe) * k, .7 + Math.random() * 1.2 * power, -Math.cos(lobe) * k); d.wait = Math.random() * .18; } };

  // --- mallet ---
  const REST = .75, S = { queued: false, angle: REST, want: REST, gap: .34, gapV: 0, mode: 'rest', draw: 0, swing: 0, near: 0, onHit: null, power: 0 };
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), q = new THREE.Quaternion();
  let spin = 0;
  const api = {
    aim(a) { S.want = S.angle + wrap(a - S.angle); },
    hover(on) { S.near = on ? 1 : 0; },
    wind(on) { S.queued = on && S.mode === 'swing'; if (S.mode === 'swing') return; S.mode = on ? 'wind' : 'rest'; if (on) S.draw = 0; },
    rub(on) { if (S.mode !== 'swing' || on) S.mode = on ? 'rub' : 'rest'; },
    cancel() { S.onHit = null; S.queued = false; S.draw = 0; S.mode = 'rest'; },
    rest() { api.aim(REST); },
    strike(power, onHit) { S.queued = false; if (S.mode === 'swing') S.onHit?.(S.angle, S.power); S.mode = 'swing'; S.swing = 0; S.from = S.gap; S.power = power; S.onHit = onHit; },
    get draw() { return S.draw; }, get angle() { return S.angle; }, get spin() { return spin; },
  };

  // --- pointer to rim ---
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -RIM_W), hit = new THREE.Vector3(), ndc = new THREE.Vector2();
  api.locate = (px, py) => { ndc.set(px / W * 2 - 1, 1 - py / H * 2); ray.setFromCamera(ndc, camera); if (!ray.ray.intersectPlane(plane, hit)) return null; return { angle: Math.atan2(hit.x, hit.z), r: Math.hypot(hit.x, hit.z), x: hit.x, z: hit.z }; };

  let W = 1, H = 1, dpr = 1, tall = false, slow = 0;
  const resize = () => { W = innerWidth; H = canvas.clientHeight || innerHeight; tall = W / H < 1 || W <= 760; dpr = Math.min(devicePixelRatio, 2); renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); camera.aspect = W / H; };
  addEventListener('resize', resize); resize();

  const cam = { ...(tall ? TALL : WIDE)[0] }, par = { x: 0, y: 0, tx: 0, ty: 0 }; let first = true;
  const look = new THREE.Vector3(), v = new THREE.Vector3(), amp = [0, 0, 0, 0], shown = [0, 0, 0, 0], box = { x: 0, y: 0, w: 0, h: 0 };
  let phase = .75, time = 0, idle = 1;
  api.parallax = (x, y) => { par.tx = x; par.ty = y; };
  // On a phone the bowl shares the screen with the four notes: fit it to the space above them.
  api.fitNotes = (top) => { if (!tall) return; const px = Math.max(110, top - 64), need = 2.35 * H / px / (2 * Math.tan(13 * Math.PI / 180)); TALL[2].d = Math.max(6.6, need / Math.max(1, 1.1 / (W / H))); TALL[2].y = (56 + px / 2) / H - .5; };

  api.frame = (dt, { view, sitting, dusk, bands, level, flexGain, solo }) => {
    time += dt;
    // camera
    const V = tall ? TALL : WIDE, i = clamp(Math.floor(view), 0, 2), f = smoothstep(clamp(view - i, 0, 1), .08, .92), A = V[i], B = V[i + 1];
    for (const k in cam) { const t = sitting ? V[4][k] : lerp(A[k], B[k], f); cam[k] = first ? t : damp(cam[k], t, sitting ? 1.6 : 7, dt); } first = false;
    par.x = damp(par.x, reduced ? 0 : par.tx, 2.5, dt); par.y = damp(par.y, reduced ? 0 : par.ty, 2.5, dt);
    const az = (cam.az + par.x * 5) * Math.PI / 180, el = (cam.el + par.y * 2.5) * Math.PI / 180;
    const fit = Math.max(1, (tall ? 1.1 : 1.45) / (W / H)), d = cam.d * fit;
    look.set(0, cam.ty, 0); camera.position.set(Math.sin(az) * Math.cos(el) * d, cam.ty + Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d); camera.lookAt(look);
    camera.setViewOffset(W, H, -cam.x * W, -cam.y * H, W, H); camera.updateMatrixWorld();

    // rim, slowed down until the eye can follow it
    for (let n = 0; n < 4; n++) { const t = Math.pow(bands[n], 2.2) * (solo === null || solo === n ? 1 : 0); shown[n] = damp(shown[n], t, t > shown[n] ? 22 : 9, dt); }
    const F = [7.5, 10.5, 14, 18], G = [1, .55, .35, .25];
    const u = bowl.uniforms.uAmp.value; const g = reduced ? flexGain * .3 : flexGain;
    u.set(...shown.map((s, n) => s * Math.cos(time * F[n]) * g * (solo === n ? .085 : G[n] * .03)));
    bowl.uniforms.uPhase.value = water.uniforms.uPhase.value = phase; water.uniforms.uAmp.value.copy(u); bowl.uniforms.uDusk.value = water.uniforms.uDusk.value = dusk; relight(dusk);
    for (let n = 0; n < 4; n++) amp[n] = shown[n] * [1, .8, .6, .5][n] * (solo === n ? 1.5 : 1) * (reduced ? .4 : 1);

    // mallet
    const before = S.angle; S.angle = damp(S.angle, S.want, S.mode === 'rub' ? 22 : 11, dt); spin = (S.angle - before) / Math.max(dt, 1e-3);
    if (S.mode === 'wind') S.draw = Math.min(1, S.draw + dt / .8);
    if (S.mode === 'swing') { S.swing += dt / .085; const e = Math.min(1, S.swing); S.gap = lerp(S.from, 0, e * e * e); if (e >= 1) { S.mode = S.queued ? 'wind' : 'rest'; S.queued = false; S.gapV = 1.5 + S.power * 2.4; S.draw = 0; const cb = S.onHit; S.onHit = null; spray(S.angle, S.power); phase = S.angle; for (let k = 0; k < 4; k++) { const a = S.angle + k * Math.PI / 2; water.drop(Math.sin(a) * .8, Math.cos(a) * .8, .07, .1 + S.power * .16); } cb?.(S.angle, S.power); } }
    else { const want = S.mode === 'rub' ? 0 : S.mode === 'wind' ? .2 + S.draw * .5 : sitting ? .62 : S.near ? .2 : .36 + (reduced ? 0 : Math.sin(time * 1.1) * .012);
      const st = S.mode === 'rub' ? 420 : 130; S.gapV += ((want - S.gap) * st - S.gapV * (S.mode === 'rub' ? 38 : 17)) * dt; S.gap = Math.max(0, S.gap + S.gapV * dt); }
    const a = S.angle, reach = RIM_R + .022 + HEAD_R + S.gap, tilt = .2 + S.gap * .5, lag = S.mode === 'rub' ? clamp(-spin * .045, -.28, .28) : 0;
    mallet.position.set(Math.sin(a) * reach, RIM_W - .02 + S.gap * .22, Math.cos(a) * reach);
    dir.set(Math.sin(a) * Math.sin(tilt) + Math.cos(a) * lag, Math.cos(tilt), Math.cos(a) * Math.sin(tilt) - Math.sin(a) * lag).normalize(); mallet.quaternion.slerp(q.setFromUnitVectors(up, dir), 1 - Math.exp(-dt * 26));
    if (S.mode === 'rub') phase = a;

    // droplets
    for (let k = 0; k < ND; k++) { const p = D[k]; let s = 0; if (p.on) { if (p.wait > 0) p.wait -= dt; else { p.v.y -= 5.2 * dt; p.p.addScaledVector(p.v, dt); s = p.s; if (p.p.y < SEAT + WATER_Y && p.v.y < 0) { p.on = false; s = 0; water.drop(p.p.x, p.p.z, .022 + p.s, .1); } } } M.makeScale(s, s, s).setPosition(p.p); dropMesh.setMatrixAt(k, M); } dropMesh.instanceMatrix.needsUpdate = true;
    if (!reduced && (idle -= dt) < 0) { idle = 3 + Math.random() * 4; const r = Math.sqrt(Math.random()) * .7, t = Math.random() * TAU; water.drop(Math.sin(t) * r, Math.cos(t) * r, .035, .09); }
    water.step(dt, amp, phase);

    key.color.setRGB(1, lerp(.95, .88, dusk), lerp(.88, .76, dusk)); key.intensity = lerp(2.4, .85, dusk); shade.material.opacity = lerp(.26, .5, dusk); contact.material.uniforms.k.value = lerp(1, 1.35, dusk);
    renderer.render(scene, camera);

    // screen box of the bowl for the hit target
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let k = 0; k < 16; k++) { const t = k / 16 * TAU; for (const [r, y] of [[1.24, RIM_W], [.8, .2]]) { v.set(Math.sin(t) * r, y, Math.cos(t) * r).project(camera); const px = (v.x * .5 + .5) * W, py = (.5 - v.y * .5) * H; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } }
    box.x = x0; box.y = y0; box.w = x1 - x0; box.h = y1 - y0;

    // step resolution down if the machine is struggling
    slow = dt > .03 ? slow + 1 : Math.max(0, slow - 1); if (slow > 45 && dpr > 1) { dpr = Math.max(1, dpr - .5); slow = 0; renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); }
    return box;
  };
  return api;
}
