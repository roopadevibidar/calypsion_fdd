// 3D detail of the condensation case from the site walk: an insulated chilled-water
// pipe where the lagging is cut back at the energy valve, exposing cold steel and
// flanges; condensate drips onto the leak-detection cable below while chilled water flows.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface PipeApi { update(s: { wet: boolean; flowing: boolean; label: string }): void; dispose(): void }

export function mountPipeDetail(el: HTMLElement): PipeApi {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  el.appendChild(renderer.domElement);
  const tag = document.createElement('div');
  tag.style.cssText = 'position:absolute;left:10px;top:8px;font:500 10px "IBM Plex Mono",monospace;color:#A9BACD;pointer-events:none';
  el.appendChild(tag);

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  cam.position.set(2.2, 1.25, 3.4);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.target.set(0, 1.05, 0); controls.enableDamping = true; controls.enablePan = false; controls.minDistance = 2.5; controls.maxDistance = 9;
  scene.add(new THREE.HemisphereLight(0xeef3ff, 0x2a3342, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.8); key.position.set(3, 5, 4); scene.add(key);

  const M = (c: number, r = 0.7, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const lag = M(0x6f777e, 0.95), lagEnd = M(0x3a3f44, 0.95), steel = M(0x7d848b, 0.4, 0.7), flange = M(0x5b6167, 0.45, 0.6);
  const actuator = M(0xf2662b, 0.5), body = M(0x2b2f33, 0.5, 0.4), white = M(0xe8e8e4, 0.6), ceiling = M(0xdedbd3, 0.95);
  const cyl = (r: number, len: number, m: THREE.Material, x: number) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 40), m); o.rotation.z = Math.PI / 2; o.position.set(x, 1.6, 0); scene.add(o); return o; };

  // ceiling soffit and a second (fully insulated) pipe behind, for context
  const soffit = new THREE.Mesh(new THREE.BoxGeometry(8, 0.08, 3), ceiling); soffit.position.set(0, 2.25, -0.4); scene.add(soffit);
  cyl(0.26, 8, lag, 0).position.set(0, 1.95, -0.9);
  // main CHW pipe: insulated runs either side, insulation cut back at the valve
  cyl(0.24, 2.6, lag, -2.25); cyl(0.24, 2.6, lag, 2.25);
  for (const x of [-0.95, 0.95]) cyl(0.245, 0.02, lagEnd, x); // ragged cut faces
  cyl(0.11, 1.9, steel, 0); // bare steel
  for (const x of [-0.55, 0.55]) cyl(0.19, 0.06, flange, x);
  const vb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), body); vb.position.set(0, 1.6, 0); scene.add(vb);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 10), steel); stem.position.set(0, 1.83, 0); scene.add(stem);
  const act = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.2), actuator); act.position.set(0, 2.0, 0); scene.add(act);
  const sensorBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.14), M(0xb9bdc1, 0.5, 0.3)); sensorBox.position.set(-0.35, 1.62, 0.16); scene.add(sensorBox);
  // drain hoses hung under the valve (as improvised on site)
  const hoseCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.2, 1.45, 0.05), new THREE.Vector3(-0.35, 0.9, 0.2), new THREE.Vector3(-0.1, 0.55, 0.25), new THREE.Vector3(0.15, 0.85, 0.15)]);
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 40, 0.025, 8), M(0x8fa7c4, 0.8)));
  // floor and leak-detection cable
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), M(0x6f7378, 0.95)); floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-3, 0.02, 0.6), new THREE.Vector3(-0.8, 0.02, 0.2), new THREE.Vector3(0.5, 0.02, 0.1), new THREE.Vector3(3, 0.02, 0.5)]), 60, 0.02, 8), M(0xd9c34a, 0.6));
  scene.add(cable);
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.45, 32), new THREE.MeshStandardMaterial({ color: 0x6fb7ff, roughness: 0.05, transparent: true, opacity: 0.6 }));
  puddle.rotation.x = -Math.PI / 2; puddle.position.set(0, 0.03, 0.08); scene.add(puddle);
  // condensate beads on the bare steel and falling drips
  const waterM = new THREE.MeshStandardMaterial({ color: 0x9fd1ff, roughness: 0.05, transparent: true, opacity: 0.85 });
  const beads = Array.from({ length: 26 }, (_, i) => { const b = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), waterM); const a = Math.PI * (1.15 + (i % 7) * 0.1); b.position.set(-0.85 + (i / 26) * 1.7, 1.6 + Math.sin(a) * 0.112, Math.cos(a) * 0.112); scene.add(b); return b; });
  const drips = Array.from({ length: 6 }, () => { const d = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), waterM); scene.add(d); return d; });
  void white;

  let st = { wet: true, flowing: true, label: '' };
  const resize = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const ro = new ResizeObserver(resize); ro.observe(el); resize();
  let raf = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    controls.update();
    const wet = st.wet && st.flowing;
    beads.forEach(b => (b.visible = st.flowing));
    puddle.visible = st.wet;
    (cable.material as THREE.MeshStandardMaterial).emissive.setHex(st.wet ? 0xff3b2b : 0x000000);
    (cable.material as THREE.MeshStandardMaterial).emissiveIntensity = st.wet ? 0.5 + 0.3 * Math.sin(now / 250) : 0;
    drips.forEach((d, i) => {
      d.visible = wet;
      const ph = (now / 1100 + i / drips.length) % 1;
      d.position.set(-0.5 + i * 0.2, 1.47 - ph * 1.44, 0.02);
    });
    renderer.render(scene, cam);
  };
  raf = requestAnimationFrame(loop);
  return {
    update(s) { st = s; tag.textContent = s.label; },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); renderer.domElement.remove(); tag.remove(); },
  };
}
