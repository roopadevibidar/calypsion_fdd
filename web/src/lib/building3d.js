// Minimal GLB viewer for the building overview: section cut, floor bands, orbit, picking.
import * as THREE_NS from 'three';

function parseGLB(THREE, ab) {
  const dv = new DataView(ab);
  const jl = dv.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 20, jl)));
  const bin = 20 + jl + 8;
  const CT = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const acc = i => {
    const a = j.accessors[i], bv = j.bufferViews[a.bufferView], T = CT[a.componentType], n = NC[a.type];
    const off = bin + (bv.byteOffset || 0) + (a.byteOffset || 0), es = T.BYTES_PER_ELEMENT;
    const stride = bv.byteStride || es * n;
    if (stride === es * n && off % es === 0) return new T(ab.slice(off, off + a.count * n * es));
    const out = new T(a.count * n), src = new DataView(ab);
    const rd = T === Float32Array ? (o) => src.getFloat32(o, true) : T === Uint32Array ? (o) => src.getUint32(o, true) : T === Uint16Array ? (o) => src.getUint16(o, true) : (o) => src.getUint8(o);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = rd(off + k * stride + c * es);
    return out;
  };
  const mats = (j.materials || []).map(m => {
    const p = m.pbrMetallicRoughness || {}, f = p.baseColorFactor || [1, 1, 1, 1];
    const mat = new THREE.MeshStandardMaterial({ name: m.name, metalness: p.metallicFactor ?? 1, roughness: p.roughnessFactor ?? 1, side: THREE.DoubleSide });
    mat.color.setRGB(f[0], f[1], f[2]);
    if (m.alphaMode === 'BLEND') { mat.transparent = true; mat.opacity = f[3]; mat.depthWrite = false; }
    const es = m.extensions && m.extensions.KHR_materials_emissive_strength ? m.extensions.KHR_materials_emissive_strength.emissiveStrength : 1;
    if (m.emissiveFactor) { mat.emissive.setRGB(m.emissiveFactor[0], m.emissiveFactor[1], m.emissiveFactor[2]); mat.emissiveIntensity = es; }
    else if (m.extensions && m.extensions.KHR_materials_emissive_strength) { mat.emissive.copy(mat.color); mat.emissiveIntensity = es * 0.35; }
    return mat;
  });
  const meshes = [];
  const build = (ni, parent) => {
    const n = j.nodes[ni], o = new THREE.Group();
    o.name = n.name || '';
    if (n.matrix) o.applyMatrix4(new THREE.Matrix4().fromArray(n.matrix));
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    if (n.mesh != null) for (const pr of j.meshes[n.mesh].primitives) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(acc(pr.attributes.POSITION), 3));
      if (pr.attributes.NORMAL != null) g.setAttribute('normal', new THREE.BufferAttribute(acc(pr.attributes.NORMAL), 3));
      if (pr.indices != null) g.setIndex(new THREE.BufferAttribute(acc(pr.indices), 1));
      if (pr.attributes.NORMAL == null) g.computeVertexNormals();
      const me = new THREE.Mesh(g, pr.material != null ? mats[pr.material] : new THREE.MeshStandardMaterial());
      me.name = o.name; o.add(me); meshes.push(me);
    }
    (n.children || []).forEach(c => build(c, o));
    parent.add(o);
  };
  const root = new THREE.Group();
  (j.scenes[j.scene || 0].nodes).forEach(ni => build(ni, root));
  return { root, meshes, mats };
}

export async function mountBuilding(el, { url, floors, onHover, onPick }) {
  const THREE = THREE_NS;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;outline:none';
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(28, 1, 1, 3000);
  scene.add(new THREE.HemisphereLight(0xd6e6ff, 0x1a2333, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(70, 110, 55); scene.add(sun);
  const rim = new THREE.DirectionalLight(0x8db4ff, 0.8); rim.position.set(-60, 40, -70); scene.add(rim);

  const ab = await (await fetch(url)).arrayBuffer();
  const { root, meshes, mats } = parseGLB(THREE, ab);
  const cutBelow = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e4);
  const cutAbove = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1e4);
  mats.forEach(m => { m.clippingPlanes = [cutBelow]; });
  scene.add(root);
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x8db4ff, transparent: true, opacity: 0.035, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [cutAbove] });
  const ghost = new THREE.Group();
  root.updateMatrixWorld(true);
  meshes.forEach(m => { const g = new THREE.Mesh(m.geometry, ghostMat); g.matrixAutoUpdate = false; g.matrix.copy(m.matrixWorld); ghost.add(g); });
  scene.add(ghost);

  const HX = 14.5, HZ = 11.2;
  const bands = floors.map(([y0, y1], i) => {
    const h = y1 - y0, geo = new THREE.BoxGeometry(HX * 2, h - 0.12, HZ * 2);
    const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ transparent: true, opacity: 0 }));
    const proxy = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false }));
    proxy.userData.i = i;
    const g = new THREE.Group(); g.position.y = (y0 + y1) / 2; g.add(fill, edge, proxy); scene.add(g);
    return { fill, edge, proxy, mid: (y0 + y1) / 2 };
  });

  const view = { az: 0.72, el: 0.32, dist: 235, ty: 27, tdist: 235, tty: 27 };
  let st = { sel: null, hov: null, styles: [], cut: true };
  const update = (n) => {
    st = Object.assign(st, n);
    const top = st.sel != null && st.cut && st.sel < floors.length - 1 ? floors[st.sel][0] + Math.min(1.8, (floors[st.sel][1] - floors[st.sel][0]) * 0.5) : 1e4;
    cutBelow.constant = top; cutAbove.constant = -top; ghost.visible = top < 1e4;
    bands.forEach((b, i) => {
      const s = st.styles[i] || {};
      let fc = s.fill || '#38D0E8', fa = s.fa || 0, ec = s.edge || '#38D0E8', ea = s.ea || 0;
      if (i === st.hov && i !== st.sel) { ec = '#E6EDF5'; ea = 0.9; fa = Math.max(fa, 0.08); if (!s.fill) fc = '#E6EDF5'; }
      if (i === st.sel) { fc = '#38D0E8'; fa = 0.2; ec = '#38D0E8'; ea = 1; }
      b.fill.material.color.set(fc); b.fill.material.opacity = fa; b.fill.visible = fa > 0;
      b.edge.material.color.set(ec); b.edge.material.opacity = ea; b.edge.visible = ea > 0;
    });
    if (st.sel != null) { view.tty = 27 + (bands[st.sel].mid - 27) * 0.35; view.tdist = 205; } else { view.tty = 27; view.tdist = 235; }
  };

  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  const pick = (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, cam);
    const hit = ray.intersectObjects(bands.map(b => b.proxy), false)[0];
    return hit ? hit.object.userData.i : null;
  };
  let drag = null, lastHov = null;
  const dom = renderer.domElement;
  const down = e => { drag = { x: e.clientX, y: e.clientY, az: view.az, el: view.el, moved: false }; dom.setPointerCapture(e.pointerId); };
  const move = e => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      view.az = drag.az - dx * 0.006; view.el = Math.max(0.02, Math.min(1.3, drag.el + dy * 0.005));
      return;
    }
    const h = pick(e); if (h !== lastHov) { lastHov = h; dom.style.cursor = h != null ? 'pointer' : 'grab'; onHover && onHover(h); }
  };
  const up = e => { if (drag && !drag.moved) { const h = pick(e); if (h != null) onPick && onPick(h); } drag = null; };
  const leave = () => { if (lastHov != null) { lastHov = null; onHover && onHover(null); } };
  const wheel = e => { e.preventDefault(); view.tdist = Math.max(60, Math.min(260, view.tdist * (1 + e.deltaY * 0.001))); };
  dom.addEventListener('pointerdown', down); dom.addEventListener('pointermove', move); dom.addEventListener('pointerup', up);
  dom.addEventListener('pointerleave', leave); dom.addEventListener('wheel', wheel, { passive: false });
  dom.style.cursor = 'grab';

  const resize = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const ro = new ResizeObserver(resize); ro.observe(el); resize();
  let raf;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    view.dist += (view.tdist - view.dist) * 0.08; view.ty += (view.tty - view.ty) * 0.08;
    cam.position.set(Math.sin(view.az) * Math.cos(view.el) * view.dist, view.ty + Math.sin(view.el) * view.dist, Math.cos(view.az) * Math.cos(view.el) * view.dist);
    cam.lookAt(0, view.ty, 0);
    renderer.render(scene, cam);
  };
  loop();
  return {
    update,
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); dom.remove(); }
  };
}
