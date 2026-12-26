import * as THREE from 'three';

function clothBump() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const im = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const w = ((x >> 2) + (y >> 2)) & 1; const u = (x % 4) / 3 - .5, v = (y % 4) / 3 - .5;
    const k = 150 + (w ? 60 * (1 - 4 * u * u) : 60 * (1 - 4 * v * v)) + Math.random() * 40; const i = (y * 128 + x) * 4;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = k; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

export const SEAT = 0.2;
export function createCushion() {
  const p = [[0, 0], [.5, 0], [.82, .0], [.98, .035], [1.07, .12], [1.045, .225], [.94, .3], [.82, .315], [.7, .285], [.58, .232], [.45, .203], [0, .2]]
    .map(([x, y]) => new THREE.Vector3(x, y, 0));
  const pts = new THREE.CatmullRomCurve3(p, false, 'centripetal').getSpacedPoints(110).map((q) => new THREE.Vector2(Math.max(0, q.x), Math.max(0, q.y)));
  const g = new THREE.LatheGeometry(pts, 420); const a = g.attributes.position; const col = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i), y = a.getY(i), z = a.getZ(i), r = Math.hypot(x, z), th = Math.atan2(x, z);
    // cloth gathered toward the middle, loosest at the outer edge
    const f = Math.pow(Math.abs(Math.sin(th * 14 + Math.sin(th * 5) * .5)), .55), f2 = Math.sin(th * 43 + Math.sin(th * 9) * 2);
    const w = THREE.MathUtils.smoothstep(r, .5, .8) * THREE.MathUtils.smoothstep(y, .0, .08);
    const out = w * ((f - .75) * .006 + f2 * .001), k = r > 1e-4 ? 1 + out / r * .8 : 1;
    a.setXYZ(i, x * k, y + out * .75 * THREE.MathUtils.smoothstep(y, .1, .3), z * k);
    const ao = (.3 + .7 * THREE.MathUtils.smoothstep(r, .55, .98)) * (.35 + .65 * THREE.MathUtils.smoothstep(y, 0, .16)) * (1 - w * (1 - f) * .10);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const n = g.attributes.normal, ring = 421, rows = pts.length; // weld the seam
  for (let j = 0; j < rows; j++) { const i0 = j, i1 = (ring - 1) * rows + j; const v = new THREE.Vector3(n.getX(i0) + n.getX(i1), n.getY(i0) + n.getY(i1), n.getZ(i0) + n.getZ(i1)).normalize(); n.setXYZ(i0, v.x, v.y, v.z); n.setXYZ(i1, v.x, v.y, v.z); }
  const bump = clothBump(); bump.repeat.set(46, 14);
  const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: '#a29c90', roughness: .82, vertexColors: true, sheen: .3, sheenColor: new THREE.Color('#d8d4ca'), sheenRoughness: .42, bumpMap: bump, bumpScale: 1.1, envMapIntensity: .75 }));
  m.castShadow = m.receiveShadow = true; return m;
}

// Origin sits at the point of the head that touches the rim; the handle runs up +Y.
export function createMallet() {
  const g = new THREE.Group();
  const lathe = (arr, mat) => { const pts = new THREE.CatmullRomCurve3(arr.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal').getSpacedPoints(60).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)); const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), mat); m.castShadow = true; g.add(m); };
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#8a6a4a'; x.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 420; i++) { x.strokeStyle = `rgba(${Math.random() < .5 ? '70,48,30' : '176,142,104'},${Math.random() * .22})`; x.lineWidth = Math.random() * 2.2; const px = Math.random() * 256; x.beginPath(); x.moveTo(px, 0); x.bezierCurveTo(px + 12, 170, px - 12, 340, px + 5, 512); x.stroke(); }
  const wood = new THREE.CanvasTexture(c); wood.colorSpace = THREE.SRGBColorSpace; wood.anisotropy = 8;
  lathe([[0, .16], [.05, .16], [.054, .22], [.047, .42], [.042, .66], [.05, .86], [.058, .94], [.05, 1.0], [.028, 1.03], [0, 1.035]], new THREE.MeshPhysicalMaterial({ map: wood, roughness: .42, clearcoat: .1, clearcoatRoughness: .3 }));
  const bump = clothBump(); bump.repeat.set(9, 7);
  const suede = new THREE.MeshPhysicalMaterial({ color: '#8f897d', roughness: .95, sheen: .3, sheenColor: new THREE.Color('#d8d4ca'), sheenRoughness: .5, bumpMap: bump, bumpScale: .8, envMapIntensity: .8 });
  lathe([[0, -.245], [.045, -.243], [.076, -.222], [.086, -.18], [.087, 0], [.086, .13], [.078, .17], [.06, .182], [.045, .183]], suede);
  const cord = new THREE.MeshStandardMaterial({ color: '#3d444a', roughness: .8 });
  for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(.0605, .0085, 10, 48), cord); t.rotation.x = Math.PI / 2; t.position.y = .186 + i * .0155; t.castShadow = true; g.add(t); }
  return g;
}
export const HEAD_R = 0.087;
