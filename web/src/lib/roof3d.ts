// Procedural 3D model of the roof plant, laid out from the site-walk photos:
// cooling-tower bank with green condenser headers and blue valves, air-source
// heat pumps and stainless hot-water tanks, a curved row of VRV outdoor units on
// cable trays, treated-fresh-air units with rain hoods, and the stair
// pressurisation fan with its duct. No photos or external models are used.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type Sev = 'crit' | 'warn' | 'data' | 'info' | 'ok' | 'off';
export interface UnitState { sev: Sev; label: string; detail?: string; fanHz?: number; on?: boolean; overflow?: boolean }
export interface RoofApi { update(states: Record<string, UnitState>, selected?: string | null): void; focus(group: string): void; dispose(): void }
export const ROOF_GROUPS: Record<string, { label: string; ids: string[]; cam: [number, number, number]; target: [number, number, number] }> = {
  towers: { label: 'Cooling towers', ids: ['CT-01', 'CT-02', 'CT-03', 'CT-04'], cam: [-14, 16, 8], target: [-16, 2, -14] },
  hotwater: { label: 'Heat pumps & tanks', ids: ['HP-01', 'HP-02', 'HWT-01', 'HWT-02'], cam: [14, 15, 8], target: [12, 1.5, -13] },
  vrv: { label: 'VRV outdoor units', ids: Array.from({ length: 16 }, (_, i) => 'VRV-' + String(i + 1).padStart(2, '0')), cam: [0, 24, 46], target: [0, 1, 13] },
  tfa: { label: 'Fresh-air units', ids: ['TFA-01', 'TFA-02', 'TFA-03', 'TFA-04'], cam: [-18, 12, 18], target: [-14, 2, 2] },
  fans: { label: 'Stair pressurisation', ids: ['SPF-21', 'SPF-22'], cam: [30, 9, 10], target: [24, 1.5, 0] },
  all: { label: 'Whole roof', ids: [], cam: [14, 44, 50], target: [0, 0, 1] },
};
const SEV_HEX: Record<Sev, number> = { crit: 0xff7a59, warn: 0xf2a93b, data: 0x8db4ff, info: 0x38d0e8, ok: 0x38d0e8, off: 0x6f86a3 };

export function mountRoof(el: HTMLElement, opts: { onHover?: (id: string | null) => void; onPick?: (id: string) => void }): RoofApi {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;outline:none';
  el.appendChild(renderer.domElement);
  const labels = document.createElement('div');
  labels.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
  el.appendChild(labels);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const cam = new THREE.PerspectiveCamera(36, 1, 0.5, 600);
  cam.position.set(...ROOF_GROUPS.all.cam);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.target.set(0, 0, 0);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 6; controls.maxDistance = 120;

  scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x2a3342, 0.9));
  const sun = new THREE.DirectionalLight(0xfff3e0, 2.2);
  sun.position.set(-40, 60, 30); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 35, bottom: -35, near: 1, far: 160 });
  scene.add(sun);

  // ---------------------------------------------------------------- materials
  const M = (color: number, rough = 0.8, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  const mat = {
     parapet: M(0xe7e3da, 0.9), core: M(0x8e9196, 0.85),
    frp: M(0x9fd46e, 0.7), frpDark: M(0x6fa04c, 0.7), grille: M(0x2c3a33, 0.9), pipe: M(0x58a95a, 0.55), valve: M(0x2d4a8c, 0.45, 0.3),
    wheel: M(0x3b78c6, 0.4, 0.2), steel: M(0x3c4044, 0.6, 0.5), basin: M(0x6c7176, 0.8, 0.2),
    unit: M(0xe9e8e3, 0.55), fanGrille: M(0x30363c, 0.7, 0.3), louvre: M(0xb7bcc0, 0.5, 0.3),
    stainless: M(0xe2e6ea, 0.22, 0.9), lagging: M(0xd6dadf, 0.3, 0.8), tray: M(0x55595e, 0.6, 0.6), blade: M(0x1d2328, 0.6, 0.4),
    duct: M(0xd0d4d8, 0.3, 0.85), water: new THREE.MeshStandardMaterial({ color: 0x6fb7ff, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.75 }),
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
  };
  const cyl = (r: number, h: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene, seg = 28, axis: 'y' | 'x' | 'z' = 'y') => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); o.position.set(x, y, z);
    if (axis === 'x') o.rotation.z = Math.PI / 2; if (axis === 'z') o.rotation.x = Math.PI / 2;
    o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
  };
  const pipeRun = (pts: [number, number, number][], r: number, m: THREE.Material) => {
    for (let i = 1; i < pts.length; i++) {
      const a = new THREE.Vector3(...pts[i - 1]), b = new THREE.Vector3(...pts[i]), len = a.distanceTo(b);
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 18), m);
      o.position.copy(a).add(b).multiplyScalar(0.5);
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      o.castShadow = true; scene.add(o);
      const j = new THREE.Mesh(new THREE.SphereGeometry(r * 1.02, 14, 10), m); j.position.copy(b); scene.add(j);
    }
  };

  // ---------------------------------------------------------------- roof, parapet, cores
  // Roof slab: straight north edge, curved south edge (as in the VRV photos), with a tiled finish.
  const arcZ = (x: number) => -22 + Math.sqrt(Math.max(0, 46 * 46 - x * x)) * 0.98;
  const shape = new THREE.Shape(); shape.moveTo(-36, -25); shape.lineTo(36, -25);
  for (let x = 36; x >= -36; x -= 2) shape.lineTo(x, Math.min(25, arcZ(x)));
  shape.closePath();
  const tc = document.createElement('canvas'); tc.width = tc.height = 128; const g2 = tc.getContext('2d')!;
  g2.fillStyle = '#a9aaa5'; g2.fillRect(0, 0, 128, 128); g2.strokeStyle = '#96978f'; g2.lineWidth = 2; g2.strokeRect(1, 1, 126, 126);
  const tileTex = new THREE.CanvasTexture(tc); tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping; tileTex.repeat.set(0.5, 0.5); tileTex.colorSpace = THREE.SRGBColorSpace;
  const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.4, bevelEnabled: false }), new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.95 }));
  slab.rotation.x = Math.PI / 2; slab.position.y = 0; slab.receiveShadow = true; scene.add(slab);
  box(72, 1.2, 0.3, mat.parapet, 0, 0.6, -25); box(0.3, 1.2, Math.min(25, arcZ(36)) + 25, mat.parapet, -36, 0.6, (Math.min(25, arcZ(36)) - 25) / 2); box(0.3, 1.2, Math.min(25, arcZ(36)) + 25, mat.parapet, 36, 0.6, (Math.min(25, arcZ(36)) - 25) / 2);
  for (let x = -36; x < 36; x += 2) {
    const z0 = Math.min(25, arcZ(x)), z1 = Math.min(25, arcZ(x + 2));
    const seg = box(Math.hypot(2, z1 - z0) + 0.06, 1.3, 0.35, mat.parapet, x + 1, 0.65, (z0 + z1) / 2);
    seg.rotation.y = -Math.atan2(z1 - z0, 2);
  }
  box(9, 4.2, 7, mat.core, 28, 2.1, -18); box(8, 3.6, 6, mat.core, 29, 1.8, 6); // stair / lift cores
  for (const [x, z] of [[-34, -23], [34, -23], [-20, 20], [20, 20], [33, 12]]) cyl(0.04, 6, mat.steel, x, 3, z, scene, 6); // lightning rods

  const pickables: THREE.Object3D[] = [];
  const groups = new Map<string, { obj: THREE.Group; fans: THREE.Object3D[]; anchor: THREE.Vector3; outline: THREE.LineSegments; size: THREE.Vector3 }>();
  const register = (id: string, obj: THREE.Group, fans: THREE.Object3D[] = []) => {
    obj.traverse(o => { o.userData.unit = id; });
    pickables.push(obj);
    const bb = new THREE.Box3().setFromObject(obj), size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x + 0.3, size.y + 0.3, size.z + 0.3)), new THREE.LineBasicMaterial({ color: 0x38d0e8, transparent: true, opacity: 0 }));
    outline.position.copy(c); outline.raycast = () => {}; scene.add(outline);
    groups.set(id, { obj, fans, anchor: new THREE.Vector3(c.x, bb.max.y + 0.6, c.z), outline, size });
  };
  const fanRotor = (r: number, parent: THREE.Object3D, x: number, y: number, z: number, blades = 5) => {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
    for (let i = 0; i < blades; i++) { const b = box(r * 0.92, 0.04, r * 0.22, mat.blade, r * 0.46, 0, 0, g); b.rotation.y = (i * Math.PI * 2) / blades; b.position.set(Math.cos((i * Math.PI * 2) / blades) * r * 0.46, 0, -Math.sin((i * Math.PI * 2) / blades) * r * 0.46); b.rotation.x = 0.25; }
    cyl(r * 0.12, 0.12, mat.steel, 0, 0, 0, g, 12);
    return g;
  };
  const louvres = (w: number, h: number, parent: THREE.Object3D, x: number, y: number, z: number, m: THREE.Material, rotY = 0, step = 0.22) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY; parent.add(g);
    for (let k = 0; k < Math.floor(h / step); k++) { const s = box(w, 0.035, 0.12, m, 0, -h / 2 + step / 2 + k * step, 0, g); s.rotation.x = -0.45; }
    return g;
  };

  // ---------------------------------------------------------------- cooling towers (photos 1–2)
  const ctX = [-28.5, -23.5, -18.5, -13.5];
  ctX.forEach((x, i) => {
    const g = new THREE.Group(); scene.add(g);
    box(4.6, 1.3, 4.4, mat.basin, x, 0.65, -19, g); // steel base / basin
    box(4.6, 3.6, 4.4, mat.frp, x, 3.1, -19, g);
    for (let k = -1; k <= 1; k++) box(0.08, 3.6, 4.42, mat.frpDark, x + k * 1.5, 3.1, -19, g); // panel ribs
    // air-inlet grilles (mesh panels on the front face)
    box(3.6, 1.9, 0.08, mat.grille, x, 2.6, -16.75, g);
    louvres(3.5, 1.8, g, x, 2.6, -16.68, mat.frpDark, 0, 0.16);
    const stack = cyl(1.6, 0.9, mat.frp, x, 5.35, -19, g, 32);
    stack.scale.set(1, 1, 1);
    cyl(1.62, 0.05, mat.grille, x, 5.82, -19, g, 32);
    const fan = fanRotor(1.45, g, x, 5.7, -19, 6);
    register(coolingId(i), g, [fan]);
  });
  // Condenser-water headers and risers with butterfly valves (green pipes, blue valve bodies)
  pipeRun([[-31, 0.7, -15.2], [-10, 0.7, -15.2], [-8, 0.7, -13], [-8, 0.7, -4]], 0.32, mat.pipe);
  pipeRun([[-31, 1.5, -14.3], [-9, 1.5, -14.3], [-7, 1.5, -12.5], [-7, 1.5, -4]], 0.32, mat.pipe);
  ctX.forEach(x => {
    pipeRun([[x - 0.9, 0.7, -15.2], [x - 0.9, 2.6, -15.2], [x - 0.9, 2.6, -16.7]], 0.18, mat.pipe);
    pipeRun([[x + 0.9, 1.5, -14.3], [x + 0.9, 4.9, -14.3], [x + 0.9, 4.9, -16.7]], 0.18, mat.pipe);
    for (const [vx, vy, vz] of [[x - 0.9, 1.7, -15.2], [x + 0.9, 3.4, -14.3]] as const) {
      cyl(0.3, 0.32, mat.valve, vx, vy, vz, scene, 16);
      const w = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 8, 20), mat.wheel); w.position.set(vx, vy, vz + 0.55); scene.add(w);
    }
  });
  // overflow drip particles for a passing make-up valve
  const drips = new THREE.Group(); scene.add(drips);
  const dripMeshes = Array.from({ length: 18 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat.water); m.visible = false; drips.add(m); return m; });
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32), mat.water); puddle.rotation.x = -Math.PI / 2; puddle.position.set(-13.5, 0.02, -16); puddle.visible = false; scene.add(puddle);

  // ---------------------------------------------------------------- heat pumps and hot-water tanks (photos 3–4)
  [[3.5, 'HP-01'], [8, 'HP-02']].forEach(([x, id]) => {
    const g = new THREE.Group(); scene.add(g);
    box(2.4, 0.25, 1.4, mat.steel, x as number, 0.12, -14, g);
    box(2.2, 2.4, 1.3, mat.unit, x as number, 1.45, -14, g);
    box(1.8, 1.3, 0.05, mat.fanGrille, x as number, 1.9, -13.32, g);
    cyl(0.85, 0.6, mat.unit, x as number, 2.95, -14, g, 28);
    cyl(0.86, 0.04, mat.fanGrille, x as number, 3.26, -14, g, 28);
    const f = fanRotor(0.75, g, x as number, 3.2, -14, 4);
    register(id as string, g, [f]);
  });
  [[15, 'HWT-01'], [21, 'HWT-02']].forEach(([x, id]) => {
    const g = new THREE.Group(); scene.add(g);
    cyl(1.75, 4.6, mat.stainless, x as number, 2.4, -15, g, 40);
    cyl(1.0, 0.5, mat.stainless, x as number, 4.95, -15, g, 30);
    for (const yy of [1.6, 3.3]) cyl(1.77, 0.05, mat.lagging, x as number, yy, -15, g, 40); // cladding bands
    for (let k = 0; k < 4; k++) box(0.12, 0.2, 0.12, mat.steel, (x as number) + Math.cos(k * Math.PI / 2) * 1.5, 0.1, -15 + Math.sin(k * Math.PI / 2) * 1.5, g);
    register(id as string, g);
  });
  // insulated (silver) hot-water flow/return between heat pumps and tanks
  pipeRun([[3.5, 0.5, -12.9], [3.5, 0.5, -11.8], [13.2, 0.5, -11.8], [13.2, 1.2, -13.5]], 0.17, mat.lagging);
  pipeRun([[8, 0.9, -12.9], [8, 0.9, -11.2], [19.2, 0.9, -11.2], [19.2, 1.5, -13.5]], 0.17, mat.lagging);
  pipeRun([[15, 0.7, -12.9], [15, 0.7, -10.4], [24, 0.7, -10.4]], 0.15, mat.lagging);

  // ---------------------------------------------------------------- VRV outdoor units on the curved edge (photos 6–8)
  const vrvPos: [number, number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const a = Math.PI * (0.24 + (0.52 * i) / 15), R = 40.5, x = R * Math.cos(a), z = -22 + R * Math.sin(a) * 0.98 - 1.6;
    vrvPos.push([-x, z, -(a - Math.PI / 2)]);
  }
  vrvPos.forEach(([x, z, rot], i) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
    g.scale.setScalar(1.35);
    box(1.5, 0.45, 1.0, mat.steel, 0, 0.22, 0, g);
    box(1.35, 1.75, 0.85, mat.unit, 0, 1.33, 0, g);
    box(1.05, 1.1, 0.04, mat.fanGrille, 0, 1.15, 0.44, g);
    box(1.36, 0.08, 0.86, mat.fanGrille, 0, 2.23, 0, g);
    const f = fanRotor(0.5, g, 0, 2.29, 0, 4);
    register('VRV-' + String(i + 1).padStart(2, '0'), g, [f]);
  });
  // cable tray on low stands in front of the VRV row
  for (let i = 0; i < 15; i++) {
    const [x0, z0] = vrvPos[i], [x1, z1] = vrvPos[i + 1];
    const t = box(Math.hypot(x1 - x0, z1 - z0) + 0.1, 0.12, 0.5, mat.tray, (x0 + x1) / 2, 0.45, (z0 + z1) / 2 - 2.2);
    t.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    box(0.06, 0.45, 0.06, mat.steel, (x0 + x1) / 2, 0.22, (z0 + z1) / 2 - 2.2);
  }

  // ---------------------------------------------------------------- treated fresh-air units with rain hoods (photos 9–11)
  [[-24, 'TFA-01'], [-19, 'TFA-02'], [-14, 'TFA-03'], [-9, 'TFA-04']].forEach(([x, id]) => {
    const g = new THREE.Group(); scene.add(g);
    const X = x as number;
    for (const dx of [-1.3, 1.3]) for (const dz of [-1.2, 1.2]) box(0.18, 0.9, 0.18, mat.louvre, X + dx, 0.45, 2 + dz, g);
    box(3.2, 3.4, 3.0, mat.unit, X, 2.6, 2, g);
    louvres(2.9, 3.0, g, X, 2.6, 3.52, mat.louvre, 0, 0.2);
    box(3.6, 0.08, 3.6, mat.unit, X, 4.38, 2.2, g); // rain hood
    box(1.8, 1.0, 1.6, mat.unit, X, 4.9, 1.8, g);
    box(2.2, 0.06, 2.0, mat.unit, X, 5.44, 1.8, g);
    register(id as string, g);
  });

  // ---------------------------------------------------------------- stair pressurisation fans with duct (photo 5)
  [[22.5, -2, 'SPF-21'], [22.5, -9, 'SPF-22']].forEach(([x, z, id]) => {
    const g = new THREE.Group(); scene.add(g);
    const X = x as number, Z = z as number;
    cyl(0.75, 2.0, mat.duct, X, 1.1, Z, g, 28, 'x');
    for (const dx of [-1, 1]) cyl(0.82, 0.08, mat.duct, X + dx, 1.1, Z, g, 28, 'x');
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.3, 1.6, 24), mat.duct); cone.rotation.z = Math.PI / 2; cone.position.set(X - 1.8, 1.1, Z); g.add(cone);
    box(3.2, 1.6, 1.8, mat.duct, X + 2.6, 1.1, Z, g); // duct to the stair core
    box(0.18, 0.18, 0.18, M(0x2f6f3a), X, 1.95, Z, g); // isolator box
    const f = fanRotor(0.6, g, X, 1.1, Z, 6); f.rotation.z = Math.PI / 2;
    register(id as string, g, [f]);
  });

  // ---------------------------------------------------------------- labels (DOM overlays)
  const groupLabels = Object.entries(ROOF_GROUPS).filter(([k]) => k !== 'all').map(([k, g]) => {
    const div = document.createElement('div');
    div.textContent = g.label.toUpperCase();
    div.style.cssText = 'position:absolute;transform:translate(-50%,-100%);font:600 10px "IBM Plex Mono",monospace;letter-spacing:.08em;color:#A9BACD;background:#0A1220cc;border:1px solid #22385A;padding:2px 6px;white-space:nowrap';
    labels.appendChild(div);
    const ids = g.ids.filter(id => groups.has(id));
    const c = new THREE.Vector3(); ids.forEach(id => c.add(groups.get(id)!.anchor)); c.multiplyScalar(1 / Math.max(1, ids.length)); c.y += 2.2;
    return { key: k, div, pos: c };
  });
  const unitLabels = new Map<string, HTMLDivElement>();
  for (const id of groups.keys()) {
    const div = document.createElement('div');
    div.style.cssText = 'position:absolute;transform:translate(-50%,-100%);font:500 10px "IBM Plex Mono",monospace;white-space:nowrap;padding:1px 5px;border:1px solid;display:none';
    labels.appendChild(div); unitLabels.set(id, div);
  }

  let states: Record<string, UnitState> = {};
  let selected: string | null = null, hovered: string | null = null;
  const applyStyles = () => {
    for (const [id, g] of groups) {
      const st = states[id], sev = st?.sev ?? 'ok';
      const om = g.outline.material as THREE.LineBasicMaterial;
      const alert = sev === 'crit' || sev === 'warn' || sev === 'data';
      om.color.setHex(id === selected ? 0xe6edf5 : SEV_HEX[sev]);
      om.opacity = id === selected ? 1 : alert ? 0.95 : id === hovered ? 0.7 : 0;
      g.obj.traverse(o => {
        const mm = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!mm || !(o as THREE.Mesh).isMesh || !('emissive' in mm)) return;
        if (!o.userData.ownMat) { (o as THREE.Mesh).material = mm.clone(); o.userData.ownMat = true; }
        const m2 = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
        m2.emissive.setHex(alert ? SEV_HEX[sev] : id === hovered || id === selected ? 0x38d0e8 : 0x000000);
        m2.emissiveIntensity = alert ? 0.1 : id === hovered || id === selected ? 0.08 : 0;
      });
      const div = unitLabels.get(id)!;
      const show = alert || id === hovered || id === selected;
      div.style.display = show ? 'block' : 'none';
      if (show) {
        const c = '#' + SEV_HEX[sev].toString(16).padStart(6, '0');
        div.textContent = st?.label ? `${id} · ${st.label}` : id;
        div.style.color = id === selected ? '#E6EDF5' : c; div.style.borderColor = c; div.style.background = '#0A1220e6';
      }
    }
    const ov = Object.entries(states).find(([, s]) => s.overflow);
    const ct = ov ? groups.get(ov[0]) : null;
    dripMeshes.forEach(m => (m.visible = !!ct)); puddle.visible = !!ct;
    if (ct) puddle.position.set(ct.anchor.x, 0.02, -16.2);
    dripOrigin = ct ? new THREE.Vector3(ct.anchor.x, 1.25, -16.7) : null;
  };
  let dripOrigin: THREE.Vector3 | null = null;

  // ---------------------------------------------------------------- picking
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  const pick = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, cam);
    const hit = ray.intersectObjects(pickables, true)[0];
    return hit ? (hit.object.userData.unit as string) : null;
  };
  let down: { x: number; y: number } | null = null;
  const dom = renderer.domElement;
  const onMove = (e: PointerEvent) => { const h = pick(e); if (h !== hovered) { hovered = h; dom.style.cursor = h ? 'pointer' : 'grab'; opts.onHover?.(h); applyStyles(); } };
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent) => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) { const h = pick(e); if (h) opts.onPick?.(h); } down = null; };
  dom.addEventListener('pointermove', onMove); dom.addEventListener('pointerdown', onDown); dom.addEventListener('pointerup', onUp);

  // ---------------------------------------------------------------- camera fly-to
  let fly: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; k: number } | null = null;
  const flyTo = (pos: THREE.Vector3, target: THREE.Vector3) => { fly = { from: cam.position.clone(), to: pos, tFrom: controls.target.clone(), tTo: target, k: 0 }; };

  const resize = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const ro = new ResizeObserver(resize); ro.observe(el); resize();
  const v = new THREE.Vector3();
  const place = (div: HTMLElement, p: THREE.Vector3) => {
    v.copy(p).project(cam);
    const behind = v.z > 1;
    div.style.left = ((v.x + 1) / 2) * el.clientWidth + 'px'; div.style.top = ((1 - v.y) / 2) * el.clientHeight + 'px';
    div.style.visibility = behind ? 'hidden' : 'visible';
  };
  let raf = 0, last = performance.now();
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (fly) { fly.k = Math.min(1, fly.k + dt * 1.4); const e = 1 - (1 - fly.k) ** 3; cam.position.lerpVectors(fly.from, fly.to, e); controls.target.lerpVectors(fly.tFrom, fly.tTo, e); if (fly.k >= 1) fly = null; }
    controls.update();
    for (const [id, g] of groups) {
      const st = states[id];
      const on = st?.on ?? true, hz = st?.fanHz ?? 45;
      for (const f of g.fans) f.rotation.y += on ? dt * (hz / 50) * 14 : 0;
    }
    if (dripOrigin) dripMeshes.forEach((m, i) => { const ph = ((now / 900 + i / dripMeshes.length) % 1); m.position.set(dripOrigin!.x - 1.6 + (i % 6) * 0.6, dripOrigin!.y - ph * 1.2, dripOrigin!.z - 0.05); });
    renderer.render(scene, cam);
    for (const gl of groupLabels) place(gl.div, gl.pos);
    for (const [id, div] of unitLabels) if (div.style.display !== 'none') place(div, groups.get(id)!.anchor);
  };
  raf = requestAnimationFrame(loop);

  return {
    update(s, sel) { states = s; selected = sel ?? null; applyStyles(); },
    focus(key) {
      const g = ROOF_GROUPS[key];
      if (g) { flyTo(new THREE.Vector3(...g.cam), new THREE.Vector3(...g.target)); return; }
      const u = groups.get(key);
      if (u) { const t = u.anchor.clone(); t.y -= 1; flyTo(t.clone().add(new THREE.Vector3(6, 6, 9)), t); }
    },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); dom.removeEventListener('pointermove', onMove); dom.removeEventListener('pointerdown', onDown); dom.removeEventListener('pointerup', onUp); renderer.dispose(); dom.remove(); labels.remove(); },
  };
}
const coolingId = (i: number) => 'CT-0' + (i + 1);
