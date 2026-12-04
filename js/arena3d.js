/* ============================================================
   WAR TUG — Arena 3D (Three.js, procedural, sem assets externos)
   10 personagens · corda dinâmica · animação dirigida por força
   ============================================================ */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const CHAR_H = 1.55;

/* ---------- textura procedural do chão ---------- */
function floorTexture() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');

  const base = g.createLinearGradient(0, 0, S, 0);
  base.addColorStop(0.00, '#08152e');
  base.addColorStop(0.34, '#0a1b38');
  base.addColorStop(0.50, '#0c1424');
  base.addColorStop(0.66, '#2a0b14');
  base.addColorStop(1.00, '#2b0912');
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);

  // zona azul
  const bz = g.createRadialGradient(S * 0.22, S * 0.5, 10, S * 0.22, S * 0.5, S * 0.42);
  bz.addColorStop(0, 'rgba(47,123,255,.42)');
  bz.addColorStop(1, 'rgba(47,123,255,0)');
  g.fillStyle = bz; g.fillRect(0, 0, S, S);

  // zona vermelha
  const rz = g.createRadialGradient(S * 0.78, S * 0.5, 10, S * 0.78, S * 0.5, S * 0.42);
  rz.addColorStop(0, 'rgba(255,47,74,.42)');
  rz.addColorStop(1, 'rgba(255,47,74,0)');
  g.fillStyle = rz; g.fillRect(0, 0, S, S);

  // grid
  g.globalAlpha = 0.16;
  g.strokeStyle = '#9dc4ff';
  g.lineWidth = 1.5;
  for (let i = 0; i <= S; i += S / 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke();
  }
  g.globalAlpha = 1;

  // linha central de disputa
  g.shadowColor = '#ffffff'; g.shadowBlur = 34;
  const lg = g.createLinearGradient(S * 0.5 - 4, 0, S * 0.5 + 4, 0);
  lg.addColorStop(0, 'rgba(255,255,255,0)');
  lg.addColorStop(0.5, 'rgba(255,255,255,.95)');
  lg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = lg;
  g.fillRect(S * 0.5 - 6, S * 0.18, 12, S * 0.64);
  g.shadowBlur = 0;

  // círculos concêntricos
  g.globalAlpha = 0.22; g.strokeStyle = '#c9dcff'; g.lineWidth = 3;
  for (let r = S * 0.13; r < S * 0.55; r += S * 0.11) {
    g.beginPath(); g.ellipse(S * 0.5, S * 0.5, r, r * 0.55, 0, 0, Math.PI * 2); g.stroke();
  }
  g.globalAlpha = 1;

  // vinheta
  const vg = g.createRadialGradient(S * 0.5, S * 0.5, S * 0.10, S * 0.5, S * 0.5, S * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,.88)');
  g.fillStyle = vg; g.fillRect(0, 0, S, S);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* ---------- helpers de peça ---------- */
function mat(color, emissive = 0x000000, emissiveIntensity = 1, rough = 0.45, metal = 0.25) {
  return new THREE.MeshStandardMaterial({
    color, emissive, emissiveIntensity, roughness: rough, metalness: metal, flatShading: false
  });
}
/** membro com pivô no topo (gira no ombro/quadril) */
function limbGeo(len, r1, r2) {
  const g = new THREE.CapsuleGeometry(r1, len, 4, 10);
  g.translate(0, -len / 2, 0);
  if (r2 !== undefined && r2 !== r1) {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const k = 1 + ((-y) / (len + 2 * r1)) * ((r2 / r1) - 1);
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
    }
    g.computeVertexNormals();
  }
  return g;
}

/* ---------- personagem ---------- */
function buildCharacter(team, slot, style, name) {
  const isBlue = team === 'blue';
  const cMain = isBlue ? 0x2f7bff : 0xff2f4a;
  const cDark = isBlue ? 0x0d2450 : 0x4a0d18;
  const cSkin = 0x1c2740;
  const cAccent = isBlue ? 0x7fc4ff : 0xffb3bd;

  const root = new THREE.Group();       // posição + facing
  const tilt = new THREE.Group();       // inclinação (esforço)
  const body = new THREE.Group();       // corpo
  root.add(tilt); tilt.add(body);

  const scale = { 1: 0.94, 2: 1.0, 3: 0.97, 4: 1.06, 5: 1.14 }[slot] || 1;
  body.scale.setScalar(scale);

  const mSuit = mat(cDark, cMain, 0.35, 0.55, 0.35);
  const mArmor = mat(cMain, cMain, 0.55, 0.35, 0.5);
  const mAccent = mat(cAccent, cAccent, 0.85, 0.3, 0.6);
  const mSkin = mat(cSkin, 0x000000, 0, 0.8, 0.1);

  // tronco
  const torsoGeo = new THREE.CapsuleGeometry(0.205, 0.5, 6, 14);
  const torso = new THREE.Mesh(torsoGeo, mSuit);
  torso.position.y = 0.97; torso.scale.set(1.06, 1, 0.92);
  body.add(torso);

  // peitoral
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.2), mArmor);
  chest.position.set(0, 1.08, 0.11);
  body.add(chest);

  // núcleo brilhante
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 12), mAccent);
  core.position.set(0, 1.08, 0.225);
  body.add(core);

  // cabeça
  const head = new THREE.Group();
  head.position.y = 1.44;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.155, 18, 16), mSkin);
  skull.scale.set(1, 1.06, 1.02);
  head.add(skull);

  // viseira
  const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.158, 0.158, 0.07, 18, 1, true, -1.15, 2.3), mAccent);
  visor.rotation.x = Math.PI / 2; visor.rotation.z = Math.PI;
  visor.position.set(0, 0.012, 0.0);
  head.add(visor);

  // capacete / crista por estilo
  if (style === 'giant' || style === 'tank') {
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.175, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), mArmor);
    helm.position.y = 0.02; head.add(helm);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.19, 8), mArmor);
    horn.position.set(0, 0.2, 0); head.add(horn);
  } else if (style === 'sprinter') {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 6), mAccent);
    fin.position.set(0, 0.17, -0.03); fin.rotation.x = -0.35; head.add(fin);
  } else if (style === 'tactician') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 8, 20), mAccent);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.12; head.add(ring);
  } else {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.05, 0.15), mArmor);
    plate.position.y = 0.14; head.add(plate);
  }
  body.add(head);

  // braços (puxando a corda)
  const armLen = 0.44;
  const arms = [];
  [-1, 1].forEach((side, i) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.215, 1.16, 0.03);
    const upper = new THREE.Mesh(limbGeo(armLen, 0.066, 0.052), mSuit);
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -armLen;
    const fore = new THREE.Mesh(limbGeo(armLen * 0.92, 0.055, 0.046), mSkin);
    elbow.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 10), mArmor);
    hand.position.y = -armLen * 0.95;
    elbow.add(hand);
    shoulder.add(elbow);
    body.add(shoulder);
    arms.push({ shoulder, elbow });
  });

  // pernas
  const legLen = 0.52;
  const legs = [];
  [-1, 1].forEach(side => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.115, 0.7, 0);
    const thigh = new THREE.Mesh(limbGeo(legLen, 0.082, 0.062), mSuit);
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -legLen;
    const shin = new THREE.Mesh(limbGeo(legLen * 0.9, 0.06, 0.05), mArmor);
    knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.055, 0.21), mArmor);
    foot.position.set(0, -legLen * 0.92, 0.045);
    knee.add(foot);
    hip.add(knee);
    body.add(hip);
    legs.push({ hip, knee });
  });

  // aura de time (sprite suave)
  const aura = new THREE.Mesh(
    new THREE.SphereGeometry(0.62, 16, 12),
    new THREE.MeshBasicMaterial({ color: cMain, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  aura.position.y = 0.95;
  body.add(aura);

  const flashLight = new THREE.PointLight(cMain, 0, 3.2, 2);
  flashLight.position.set(0, 1.1, 0.4);
  body.add(flashLight);

  root.userData = { team, slot, style, name, arms, legs, head, tilt, body, core, aura, flashLight, scale };
  return root;
}

/* ---------- corda ---------- */
const ROPE_SEGS = 72;
function buildRope() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ROPE_SEGS + 1) * 3), 3));
  const matRope = new THREE.MeshStandardMaterial({
    color: 0x2c2c3a, roughness: 0.82, metalness: 0.05, emissive: 0x120a06, emissiveIntensity: 0.4
  });
  const mesh = new THREE.Mesh(geo, matRope);
  mesh.frustumCulled = false;

  // fita central
  const ribbonGeo = new THREE.TorusGeometry(0.1, 0.032, 8, 16);
  const ribbon = new THREE.Mesh(ribbonGeo, new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xffd34d, emissiveIntensity: 1.4, roughness: 0.3, metalness: 0.4
  }));
  ribbon.rotation.y = Math.PI / 2;

  return { mesh, geo, ribbon };
}

/* ---------- API ---------- */
export function createArena(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: false, powerPreference: 'high-performance'
  });
  renderer.setClearColor(0x04060c, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x05070f, 0.031);

  const camera = new THREE.PerspectiveCamera(52, 0.5625, 0.1, 200);

  /* --- luzes --- */
  scene.add(new THREE.HemisphereLight(0x7ba6ff, 0x120818, 0.55));

  const key = new THREE.DirectionalLight(0xffffff, 1.25);
  key.position.set(2.5, 8, 6.5); scene.add(key);

  const rimBlue = new THREE.SpotLight(0x3f8bff, 140, 26, 0.55, 0.55, 1.6);
  rimBlue.position.set(-5.6, 7.4, 3.2); rimBlue.target.position.set(-2.2, 0.6, 0);
  scene.add(rimBlue, rimBlue.target);

  const rimRed = new THREE.SpotLight(0xff3b52, 140, 26, 0.55, 0.55, 1.6);
  rimRed.position.set(5.6, 7.4, 3.2); rimRed.target.position.set(2.2, 0.6, 0);
  scene.add(rimRed, rimRed.target);

  const midLight = new THREE.PointLight(0xffffff, 18, 10, 2);
  midLight.position.set(0, 2.6, 2.4); scene.add(midLight);

  /* --- chão --- */
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 46),
    new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.78, metalness: 0.22 })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  /* --- feixes de luz --- */
  const beams = [];
  [[-1, 0x3f8bff], [1, 0xff3b52]].forEach(([s, col]) => {
    const lg = new THREE.ConeGeometry(1.5, 9, 22, 1, true);
    const lm = new THREE.MeshBasicMaterial({
      color: col, transparent: true, opacity: 0.075,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false
    });
    const b = new THREE.Mesh(lg, lm);
    b.position.set(s * 4.1, 5.2, -2.4);
    b.rotation.z = s * 0.22;
    scene.add(b);
    beams.push(b);
  });

  /* --- poeira --- */
  const DUST = 260;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST * 3);
  const dustVel = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 15;
    dustPos[i * 3 + 1] = Math.random() * 5;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 9;
    dustVel[i] = 0.08 + Math.random() * 0.22;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0x9fc6ff, size: 0.035, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  scene.add(dust);

  /* --- torcida (silhuetas ao fundo) --- */
  const crowd = new THREE.Group();
  const crowdMat = new THREE.MeshBasicMaterial({ color: 0x0a1020 });
  for (let i = 0; i < 54; i++) {
    const s = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.32, 3, 6), crowdMat);
    const row = i < 27 ? 0 : 1;
    const idx = i % 27;
    const x = -7.5 + idx * 0.56 + (row ? 0.28 : 0);
    s.position.set(x, row ? 0.9 : 0.62, -6.2 - row * 1.1 + Math.random() * 0.5);
    s.userData.ph = Math.random() * Math.PI * 2;
    crowd.add(s);
  }
  scene.add(crowd);

  /* --- personagens --- */
  const teams = { blue: [], red: [] };
  const SLOT_X = { 1: 0.62, 2: 1.35, 3: 2.08, 4: 2.81, 5: 3.54 };
  const SLOT_Z = { 1: 0.20, 2: -0.16, 3: 0.12, 4: -0.20, 5: 0.04 };

  function spawnTeam(team, chars) {
    teams[team].forEach(c => scene.remove(c));
    teams[team] = [];
    chars.forEach(ch => {
      const obj = buildCharacter(team, ch.slot, ch.style || 'brawler', ch.name);
      const x = SLOT_X[ch.slot] * (team === 'blue' ? -1 : 1);
      obj.position.set(x, 0, SLOT_Z[ch.slot]);
      obj.rotation.y = team === 'blue' ? Math.PI / 2 : -Math.PI / 2;
      scene.add(obj);
      teams[team].push(obj);
    });
  }

  const rope = buildRope();
  scene.add(rope.mesh, rope.ribbon);

  /* --- estado --- */
  const st = {
    t: 0, tTarget: 0, tVel: 0,      // deslocamento normalizado -1..1
    effort: { blue: 0.25, red: 0.25 },
    eCur: { blue: 0.25, red: 0.25 },
    paused: false,
    victory: null,
    clock: 0,
    shake: 0,
    maxShift: 1.35,
    aspect: 0.5625
  };

  const NEED_W = 7.4;
  const camBase = new THREE.Vector3(0, 0, 0);
  const lookAt = new THREE.Vector3(0, 1.02, 0);

  function layout() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(2, rect.width), h = Math.max(2, rect.height);
    st.aspect = w / h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = st.aspect;

    // enquadra NEED_W de largura na horizontal
    const vfov = camera.fov * Math.PI / 180;
    const dist = (NEED_W / 2) / (Math.tan(vfov / 2) * st.aspect);
    const elev = 17.5 * Math.PI / 180;
    camera.position.set(
      0,
      lookAt.y + Math.sin(elev) * dist,
      Math.cos(elev) * dist
    );
    camBase.copy(camera.position);
    camera.lookAt(lookAt);
    camera.updateProjectionMatrix();
  }

  /* ---------- animação ---------- */
  let raf = null, last = performance.now(), running = true;

  function animateCharacter(obj, dt) {
    const u = obj.userData;
    const isBlue = u.team === 'blue';
    const myEff = st.eCur[u.team];
    const oppEff = st.eCur[isBlue ? 'red' : 'blue'];
    const adv = isBlue ? st.t : -st.t;          // >0 = meu time avançando
    const winning = adv > 0.05;
    const losing = adv < -0.05;

    let lean = -0.16 - myEff * 0.52;            // puxando para trás
    if (losing) lean -= Math.min(0.34, Math.abs(adv) * 0.5);

    let armBase = -1.16 - myEff * 0.16;
    let strideAmp = 0.16 + myEff * 0.5;
    let strideSpd = 3.2 + myEff * 6.5 + Math.abs(adv) * 6;

    if (u.style === 'sprinter') { strideAmp *= 1.2; strideSpd *= 1.12; }
    if (u.style === 'giant') { lean *= 0.82; strideAmp *= 0.7; strideSpd *= 0.72; }
    if (u.style === 'tank') { lean *= 0.9; strideAmp *= 0.82; }

    // vitória
    if (st.victory) {
      const won = st.victory === u.team;
      if (won) {
        const ph = st.clock * 5.2 + u.slot * 0.55;
        u.tilt.rotation.x += (0.06 - u.tilt.rotation.x) * Math.min(1, dt * 8);
        u.body.position.y = Math.abs(Math.sin(ph)) * 0.26;
        u.head.rotation.z = Math.sin(ph * 1.4) * 0.16;
        armBase = -2.75 + Math.sin(ph) * 0.22;
        strideAmp = 0.05; strideSpd = 0;
        u.flashLight.intensity = 1.6 + Math.sin(ph * 2) * 1.2;
      } else {
        u.tilt.rotation.x += (0.55 - u.tilt.rotation.x) * Math.min(1, dt * 4);
        u.body.position.y = 0.02;
        u.head.rotation.z = 0.22;
        armBase = -0.5; strideAmp = 0.02; strideSpd = 0;
        u.flashLight.intensity = 0;
      }
    } else if (st.paused) {
      u.tilt.rotation.x += (-0.1 - u.tilt.rotation.x) * Math.min(1, dt * 4);
      u.body.position.y *= 0.9;
      armBase = -1.0; strideAmp = 0.03; strideSpd = 0;
      u.flashLight.intensity = 0.3;
    } else {
      u.body.position.y *= 0.86;
      u.head.rotation.z += (0 - u.head.rotation.z) * Math.min(1, dt * 6);
      u.flashLight.intensity = myEff * 1.1;
    }

    // inclinação suavizada
    const tiltTarget = st.victory ? u.tilt.rotation.x : lean;
    if (!st.victory) u.tilt.rotation.x += (tiltTarget - u.tilt.rotation.x) * Math.min(1, dt * 5.5);

    // braços
    const grab = 0.42 + Math.sin(st.clock * (1.6 + myEff * 2.2) + u.slot) * 0.05 * myEff;
    u.arms.forEach((a, i) => {
      const side = i === 0 ? -1 : 1;
      const tgt = armBase + side * 0.08;
      a.shoulder.rotation.x += (tgt - a.shoulder.rotation.x) * Math.min(1, dt * 9);
      a.shoulder.rotation.z += ((side * (0.1 + myEff * 0.1)) - a.shoulder.rotation.z) * Math.min(1, dt * 8);
      a.elbow.rotation.x += ((grab + Math.sin(st.clock * 3 + i) * 0.04) - a.elbow.rotation.x) * Math.min(1, dt * 9);
    });

    // pernas
    const ph = st.clock * strideSpd + u.slot * 1.05 + (isBlue ? 0 : 1.6);
    u.legs.forEach((l, i) => {
      const side = i === 0 ? -1 : 1;
      const sw = Math.sin(ph + (side > 0 ? Math.PI : 0)) * strideAmp;
      l.hip.rotation.x += ((sw - 0.12 - myEff * 0.1) - l.hip.rotation.x) * Math.min(1, dt * 12);
      l.knee.rotation.x += ((Math.max(0, -sw) * 1.5 * strideAmp) - l.knee.rotation.x) * Math.min(1, dt * 12);
      l.hip.rotation.z += (side * 0.05 - l.hip.rotation.z) * Math.min(1, dt * 6);
    });

    // aura pulsante
    u.aura.material.opacity = 0.04 + myEff * 0.09 + (st.victory ? 0.06 : 0);
    u.aura.scale.setScalar(1 + myEff * 0.1 + Math.sin(st.clock * 2 + u.slot) * 0.02);
    u.core.material.emissiveIntensity = 0.5 + myEff * 2 + Math.sin(st.clock * 5) * 0.2;

    // posição: acompanha a corda, com recuo quando avança
    const baseX = (obj.userData.baseX !== undefined) ? obj.userData.baseX : obj.position.x;
    if (obj.userData.baseX === undefined) obj.userData.baseX = obj.position.x;
    obj.position.x = baseX + st.t * st.maxShift;
  }

  function updateRope(dt) {
    const pos = rope.geo.attributes.position;
    const shift = st.t * st.maxShift;
    const tension = 0.05 + Math.abs(st.t) * 0.03;
    const wob = (0.012 + st.eCur.blue * 0.02 + st.eCur.red * 0.02);

    const x0 = -6.2 + shift, x1 = 6.2 + shift;
    for (let i = 0; i <= ROPE_SEGS; i++) {
      const p = i / ROPE_SEGS;
      const x = x0 + (x1 - x0) * p;
      const center = 1 - Math.abs(p - 0.5) * 2;             // 0 nas pontas, 1 no meio
      const sag = -0.14 * (1 - Math.pow(Math.abs(p - 0.5) * 2, 2));
      const wave = Math.sin(st.clock * 9 + p * 11) * wob * center;
      const y = 1.06 + sag + wave + tension * 0;
      pos.setXYZ(i, x, y, Math.sin(p * Math.PI) * 0.03);
    }
    pos.needsUpdate = true;
    rope.geo.computeVertexNormals();

    // fita central na metade da corda
    rope.ribbon.position.set(shift, 1.06 + Math.sin(st.clock * 6) * 0.006, 0.03);
    rope.ribbon.scale.setScalar(1 + st.eCur.blue * 0.05);
    rope.ribbon.rotation.z = Math.sin(st.clock * 3) * 0.1;
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    const now = performance.now();
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (!running) return;
    st.clock += dt;

    // mola da corda
    st.tVel += (st.tTarget - st.t) * 6.4 * dt;
    st.tVel *= Math.pow(0.0025, dt);
    st.t += st.tVel * dt;
    st.t = Math.max(-1, Math.min(1, st.t));

    // suaviza esforço
    ['blue', 'red'].forEach(k => {
      st.eCur[k] += (st.effort[k] - st.eCur[k]) * Math.min(1, dt * 3.4);
    });

    updateRope(dt);
    teams.blue.forEach(o => animateCharacter(o, dt));
    teams.red.forEach(o => animateCharacter(o, dt));

    // poeira
    const dp = dust.geometry.attributes.position;
    for (let i = 0; i < DUST; i++) {
      let y = dp.getY(i) + dustVel[i] * dt;
      if (y > 5.4) { y = 0; dp.setX(i, (Math.random() - 0.5) * 15); }
      dp.setY(i, y);
    }
    dp.needsUpdate = true;

    // torcida
    crowd.children.forEach(s => {
      s.position.y = (s.position.z < -6.9 ? 0.9 : 0.62) + Math.sin(st.clock * 2.2 + s.userData.ph) * 0.05;
    });

    // feixes
    beams.forEach((b, i) => {
      b.material.opacity = 0.05 + Math.abs(st.t) * 0.06;
      b.rotation.z = (i === 0 ? -1 : 1) * (0.22 + Math.sin(st.clock * 0.6 + i) * 0.05);
    });

    // shake
    if (st.shake > 0) {
      st.shake = Math.max(0, st.shake - dt * 1.8);
      camera.position.x = camBase.x + (Math.random() - 0.5) * st.shake * 0.5;
      camera.position.y = camBase.y + (Math.random() - 0.5) * st.shake * 0.35;
    } else {
      camera.position.x += (camBase.x - camera.position.x) * Math.min(1, dt * 5);
      camera.position.y += (camBase.y - camera.position.y) * Math.min(1, dt * 5);
    }
    camera.position.z = camBase.z + Math.sin(st.clock * 0.42) * 0.16;
    camera.lookAt(lookAt);
    midLight.intensity = 14 + Math.sin(st.clock * 2.4) * 4 + Math.abs(st.t) * 10;

    renderer.render(scene, camera);
  }

  /* ---------- API pública ---------- */
  const api = {
    layout,
    start() { if (!raf) { last = performance.now(); loop(); } },
    stop() { running = false; if (raf) { cancelAnimationFrame(raf); raf = null; } },
    resume() { running = true; last = performance.now(); },

    setTeams(blueChars, redChars) {
      spawnTeam('blue', blueChars);
      spawnTeam('red', redChars);
    },

    /** t: -1 (azul dominando) .. +1 (vermelho dominando) */
    setTug(t) { st.tTarget = Math.max(-1, Math.min(1, t)); },

    /** força relativa 0..1 de cada time */
    setEffort(blue, red) {
      st.effort.blue = Math.max(0, Math.min(1, blue));
      st.effort.red = Math.max(0, Math.min(1, red));
    },

    setPaused(p) { st.paused = !!p; },

    /** impacto visual de um presente */
    pulse(team, intensity = 1) {
      const k = Math.min(1.6, intensity);
      st.shake = Math.min(1.2, st.shake + 0.16 * k);
      midLight.intensity += 22 * k;
      (teams[team] || []).forEach(o => {
        o.userData.flashLight.intensity = 3.2 * k;
      });
    },

    celebrate(winner) {
      st.victory = winner;
      st.shake = 1.1;
      (teams[winner] || []).forEach(o => { o.userData.flashLight.intensity = 3.4; });
    },

    reset() {
      st.victory = null;
      st.t = 0; st.tVel = 0; st.tTarget = 0;
      teams.blue.concat(teams.red).forEach(o => {
        o.body.position.y = 0; o.head.rotation.z = 0; o.tilt.rotation.x = -0.16;
        o.userData.flashLight.intensity = 0;
      });
    }
  };

  layout();
  window.addEventListener('resize', layout);
  return api;
}
