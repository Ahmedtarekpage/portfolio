// goals-3d.js — the 3D dashboard of /goals (owner, 2026-12-30: "dynamic 3D visualize for every category").
// Each category is a glass shape of its own (orb, cube, gem, capsule, jar, star) standing on a clay table, filled
// with its colour up to its % (today, the quarter or the year), a ring at its foot for the year (or the quarter),
// and its 3D icon floating above. The whole day's % floats in the middle. Drag to turn it, tap a shape to open it.
// Loaded by goals.js only where WebGL works; everything it shows is also in the list under it.
import * as THREE from "/vendor/three-0.160.0.module.min.js";

const isLight = () => true; // the year plan keeps its pastel look, also inside dark Time

function emojiTexture(ch) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d");
  x.textAlign = "center"; x.textBaseline = "middle";
  x.font = '92px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  x.shadowColor = "rgba(0,0,0,.35)"; x.shadowBlur = 8; x.shadowOffsetY = 5;
  x.fillText(ch || "⭐", 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function shadowTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, "rgba(0,0,0,.45)"); g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function shapeGeometry(kind) {
  let g;
  if (kind === "cube") g = new THREE.BoxGeometry(0.72, 0.72, 0.72, 2, 8, 2);
  else if (kind === "gem") { g = new THREE.OctahedronGeometry(0.5, 0); g.scale(1, 1.3, 1); }
  else if (kind === "capsule") g = new THREE.CapsuleGeometry(0.28, 0.46, 8, 24);
  else if (kind === "jar") {
    const p = [[0, 0], [0.3, 0], [0.38, 0.12], [0.41, 0.4], [0.37, 0.66], [0.25, 0.78], [0.27, 0.9], [0.0001, 0.9]].map(([a, b]) => new THREE.Vector2(a, b));
    g = new THREE.LatheGeometry(p, 40);
  } else if (kind === "star") {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.22 : 0.5, a = Math.PI / 2 + (i * Math.PI) / 5; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (i) s.lineTo(x, y); else s.moveTo(x, y); }
    s.closePath();
    g = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 3, curveSegments: 4 });
    g.translate(0, 0, -0.11);
  } else g = new THREE.SphereGeometry(0.42, 48, 32);
  g.computeBoundingBox();
  const b = g.boundingBox; g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  g.computeBoundingBox(); g.computeVertexNormals();
  return g;
}

export function mount(el, opts) {
  const reduce = !!(opts && opts.reduce);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.localClippingEnabled = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = "g-stage__canvas";
  el.insertBefore(renderer.domElement, el.firstChild);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x334466, 1.1); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 6, 4); scene.add(sun);
  const rim = new THREE.DirectionalLight(0xffc861, 0.6); rim.position.set(-4, 2, -3); scene.add(rim);

  const table = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.04, 0.22, 64), new THREE.MeshStandardMaterial({ roughness: 0.92 }));
  table.position.y = -0.11; scene.add(table);
  const spin = new THREE.Group(); scene.add(spin);
  const shadowTex = shadowTexture();
  // the middle: the whole %'s ring
  const midMat = new THREE.MeshStandardMaterial({ color: 0xffb62e, roughness: 0.35, metalness: 0.1, emissive: 0x3a2400 });
  const midTrackMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.5 });
  const mid = new THREE.Group(); scene.add(mid);
  const midTrack = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 12, 80), midTrackMat); mid.add(midTrack);
  let midArc = null, midVal = -1;

  let items = [], nodes = new Map(), R = 1.6, paused = false, raf = 0, last = performance.now(), dragging = null, spinV = 0;
  const labels = new Map();

  function paintTheme() {
    const light = isLight();
    table.material.color.set(light ? 0xe6e3f4 : 0x26355a);
    hemi.groundColor.set(light ? 0xc9c3dc : 0x223055);
    midTrackMat.color.set(light ? 0x000000 : 0xffffff);
    nodes.forEach((n) => { n.shell.material.color.set(light ? 0x8899aa : 0xffffff); n.track.material.color.set(light ? 0x000000 : 0xffffff); });
  }

  function layout() {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const n = Math.max(1, items.length);
    R = Math.max(1.25, n * 0.36);
    table.scale.set(R + 0.75, 1, R + 0.75);
    // close enough to fill the box: the table's depth and the shapes' height up and down, its width across
    const span = 2 * Math.tan((camera.fov * Math.PI) / 360);
    const needV = (2 * R + 1.6) * 0.55 + 2.3, needH = 2 * R + 2.4;
    const dist = Math.max(needV / span, needH / (span * camera.aspect));
    camera.position.set(0, dist * 0.52, dist * 0.86);
    camera.lookAt(0, 0.45, 0);
    camera.updateProjectionMatrix();
    nodes.forEach((nd, i) => placeNode(nd));
    mid.position.set(0, 0.9, 0);
  }

  function placeNode(nd) {
    const i = items.findIndex((x) => x.id === nd.id), n = items.length;
    const a = (i / n) * Math.PI * 2 + Math.PI / 2;
    nd.g.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
  }

  function makeNode(it) {
    const g = new THREE.Group();
    const geo = shapeGeometry(it.shape);
    const h = geo.boundingBox.max.y;
    const color = new THREE.Color(it.color);
    const shell = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, roughness: 0.08, metalness: 0.1, depthWrite: false }));
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    const liquid = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.05, emissive: color.clone().multiplyScalar(0.18), clippingPlanes: [plane], side: THREE.DoubleSide }));
    liquid.scale.set(0.9, 0.96, 0.9); liquid.position.y = 0.02;
    const body = new THREE.Group(); body.add(liquid); body.add(shell);
    body.position.y = 0.06;
    g.add(body);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.005; shadow.scale.set(0.9, 0.9, 1); g.add(shadow);
    const track = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 }));
    track.rotation.x = -Math.PI / 2; track.position.y = 0.02; g.add(track);
    const ringMat = new THREE.MeshStandardMaterial({ color, roughness: 0.3, emissive: color.clone().multiplyScalar(0.35) });
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTexture(it.icon), transparent: true, depthWrite: false }));
    icon.scale.set(0.46, 0.46, 1); icon.position.y = h + 0.42; g.add(icon);
    // a bigger, unseen target around it: easy to tap with a finger
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, h + 0.75, 12), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = (h + 0.75) / 2; hit.userData.id = it.id; g.add(hit);
    g.scale.setScalar(1.3);
    spin.add(g);
    shell.userData.id = it.id; liquid.userData.id = it.id;
    const lab = document.createElement("div"); lab.className = "g3-label"; el.appendChild(lab); labels.set(it.id, lab);
    return { id: it.id, key: it.icon + it.color + it.shape, g, hit, body, shell, liquid, plane, h, track, ringMat, ring: null, ringVal: -1, icon, fill: 0, target: 0, ringTarget: 0, bounce: 0 };
  }
  function dropNode(nd) {
    spin.remove(nd.g);
    nd.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    const lab = labels.get(nd.id); if (lab) lab.remove(); labels.delete(nd.id);
  }
  function setRing(nd, v) {
    const q = Math.round(v * 100);
    if (q === nd.ringVal) return;
    nd.ringVal = q;
    if (nd.ring) { nd.g.remove(nd.ring); nd.ring.geometry.dispose(); nd.ring = null; }
    if (q <= 0) return;
    nd.ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 10, 72, (Math.PI * 2 * q) / 100), nd.ringMat);
    nd.ring.rotation.set(-Math.PI / 2, 0, Math.PI / 2); nd.ring.position.y = 0.03; nd.g.add(nd.ring);
  }
  function setMid(v) {
    const q = v == null ? 0 : Math.round(v * 100);
    if (q === midVal) return;
    midVal = q;
    if (midArc) { mid.remove(midArc); midArc.geometry.dispose(); midArc = null; }
    if (q > 0) { midArc = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.075, 14, 90, (Math.PI * 2 * q) / 100), midMat); midArc.rotation.z = Math.PI / 2; midArc.scale.x = -1; mid.add(midArc); }
  }

  function set(list, total) {
    const want = new Map(list.map((x) => [x.id, x]));
    nodes.forEach((nd, id) => { const it = want.get(id); if (!it || it.icon + it.color + it.shape !== nd.key) { dropNode(nd); nodes.delete(id); } });
    items = list.slice();
    items.forEach((it) => {
      let nd = nodes.get(it.id);
      if (!nd) { nd = makeNode(it); nodes.set(it.id, nd); }
      nd.target = it.fill == null ? 0 : it.fill; nd.ringTarget = it.ring == null ? 0 : it.ring;
      nd.text = '<b>' + Math.round((it.fill || 0) * 100) + "%</b><span>" + escapeHTML(it.label) + "</span>";
      if (reduce) { nd.fill = nd.target; }
      const lab = labels.get(it.id); if (lab && lab.innerHTML !== nd.text) lab.innerHTML = nd.text;
    });
    setMid(total);
    paintTheme();
    layout();
    kick();
  }
  function escapeHTML(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  const v3 = new THREE.Vector3();
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    let moving = false;
    if (!reduce && !dragging) { spin.rotation.y += dt * 0.12 + spinV; spinV *= 0.94; moving = true; }
    else if (dragging) moving = true;
    mid.rotation.y = -spin.rotation.y * 0.5;
    const w = el.clientWidth, h = el.clientHeight;
    nodes.forEach((nd) => {
      const d = nd.target - nd.fill;
      if (Math.abs(d) > 0.002) { nd.fill += d * Math.min(1, dt * 4); moving = true; } else nd.fill = nd.target;
      setRing(nd, nd.ringTarget);
      // the liquid's top: a flat cut at the fill height, in the world (the table never tilts)
      nd.g.getWorldPosition(v3);
      const k = nd.g.scale.y, bottom = v3.y + (nd.body.position.y + nd.liquid.position.y) * k, top = bottom + nd.h * nd.liquid.scale.y * k;
      nd.plane.constant = nd.fill <= 0.001 ? bottom - 1 : bottom + (top - bottom) * Math.min(1, nd.fill);
      if (nd.bounce > 0) { nd.bounce = Math.max(0, nd.bounce - dt * 1.6); const s = 1 + Math.sin(nd.bounce * Math.PI * 3) * 0.12 * nd.bounce; nd.body.scale.set(s, s, s); moving = true; }
      nd.icon.position.y = nd.h + 0.42 + (reduce ? 0 : Math.sin(now / 700 + nd.id) * 0.04);
      // the label under each shape, in the page
      const lab = labels.get(nd.id);
      if (lab && w) {
        v3.y -= 0.12; v3.project(camera);
        lab.style.transform = "translate(" + ((v3.x * 0.5 + 0.5) * w).toFixed(1) + "px," + ((-v3.y * 0.5 + 0.5) * h).toFixed(1) + "px) translate(-50%,0)";
        lab.style.zIndex = String(Math.round((1 - v3.z) * 1000));
      }
    });
    renderer.render(scene, camera);
    if (moving && !paused) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && !paused) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  // drag to turn, tap to open
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  el.addEventListener("pointerdown", (e) => { if (e.target !== renderer.domElement) return; dragging = { x: e.clientX, y: e.clientY, moved: 0 }; renderer.domElement.setPointerCapture(e.pointerId); kick(); });
  el.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragging.x; dragging.moved += Math.abs(dx) + Math.abs(e.clientY - dragging.y); dragging.x = e.clientX; dragging.y = e.clientY;
    spin.rotation.y += dx * 0.008; spinV = dx * 0.0006; kick();
  });
  el.addEventListener("pointerup", (e) => {
    if (!dragging) return;
    const tap = dragging.moved < 8; dragging = null;
    if (!tap) return;
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects([...nodes.values()].map((n) => n.hit), false)[0];
    const id = hit && hit.object.userData.id;
    if (id != null && opts && opts.onPick) opts.onPick(id);
  });
  el.addEventListener("pointercancel", () => { dragging = null; });

  new ResizeObserver(() => { layout(); kick(); }).observe(el);
  if (window.Theme && window.Theme.onChange) window.Theme.onChange(() => { paintTheme(); kick(); });

  return {
    set,
    cheer(id) { const nd = nodes.get(id); if (nd) { nd.bounce = 1; kick(); } },
    pause(p) { paused = !!p; if (paused && raf) { cancelAnimationFrame(raf); raf = 0; } else kick(); },
    theme() { paintTheme(); kick(); },
  };
}
