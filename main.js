import * as THREE from "https://unpkg.com/three@0.166.1/build/three.module.js";

const canvas = document.getElementById("game-canvas");
const timeEl = document.getElementById("time");
const energyEl = document.getElementById("energy");
const overlay = document.getElementById("overlay");
const overlayText = document.getElementById("overlay-text");
const resumeBtn = document.getElementById("resume-btn");
const pauseBtn = document.getElementById("pause-btn");
const resetBtn = document.getElementById("reset-btn");
const jumpBtn = document.getElementById("jump-btn");
const sprintBtn = document.getElementById("sprint-btn");
const joystick = document.getElementById("joystick");
const stick = document.getElementById("stick");

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xb7d8ff, 26, 95);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 220);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // No-op: game runs fine without service worker if registration fails.
    });
  });
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const hemi = new THREE.HemisphereLight(0xddeeff, 0x3f4862, 0.95);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff7df, 1.1);
sun.position.set(12, 24, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 2;
sun.shadow.camera.far = 80;
sun.shadow.camera.left = -24;
sun.shadow.camera.right = 24;
sun.shadow.camera.top = 24;
sun.shadow.camera.bottom = -24;
scene.add(sun);

const rooftops = [];
const buildings = [];

function addRooftop(x, z, width, depth, y = 4) {
  const roofGeo = new THREE.BoxGeometry(width, 1, depth);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xe2e7f0, roughness: 0.68 });
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.set(x, y, z);
  roof.receiveShadow = true;
  roof.castShadow = true;
  scene.add(roof);

  const bodyGeo = new THREE.BoxGeometry(width + 1.2, y * 2 + 5, depth + 1.2);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x9299a9, roughness: 0.88, metalness: 0.02 });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.set(x, -((y * 2 + 5) / 2), z);
  body.receiveShadow = true;
  scene.add(body);

  rooftops.push({
    xMin: x - width / 2,
    xMax: x + width / 2,
    zMin: z - depth / 2,
    zMax: z + depth / 2,
    yTop: y + 0.5,
    mesh: roof,
  });

  buildings.push(body);
}

addRooftop(0, 0, 12, 18, 4);
addRooftop(14, -6, 14, 16, 5);
addRooftop(-15, -14, 12, 18, 6);
addRooftop(2, -22, 18, 14, 4.8);
addRooftop(20, -26, 12, 13, 5.4);
addRooftop(-16, -30, 14, 14, 5.7);

for (let i = -4; i <= 4; i += 1) {
  const fillerGeo = new THREE.BoxGeometry(8, 13 + Math.random() * 9, 8);
  const filler = new THREE.Mesh(
    fillerGeo,
    new THREE.MeshStandardMaterial({ color: 0x7b8293, roughness: 0.9 })
  );
  filler.position.set(i * 10 + (Math.random() - 0.5) * 3, -2, 16 + Math.random() * 20);
  filler.castShadow = true;
  filler.receiveShadow = true;
  scene.add(filler);
  buildings.push(filler);
}

const player = {
  pos: new THREE.Vector3(0, 6.2, 1.8),
  vel: new THREE.Vector3(),
  radius: 0.45,
  onGround: false,
  sprinting: false,
  canDoubleJump: true,
};

const playerRoot = new THREE.Group();
scene.add(playerRoot);

const body = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.38, 0.7, 6, 12),
  new THREE.MeshStandardMaterial({ color: 0xc41f1f, roughness: 0.5 })
);
body.castShadow = true;
playerRoot.add(body);

const bag = new THREE.Mesh(
  new THREE.BoxGeometry(0.42, 0.48, 0.22),
  new THREE.MeshStandardMaterial({ color: 0xd7dce5, roughness: 0.7 })
);
bag.position.set(0, 0.16, -0.28);
bag.castShadow = true;
playerRoot.add(bag);

const head = new THREE.Mesh(
  new THREE.SphereGeometry(0.23, 20, 16),
  new THREE.MeshStandardMaterial({ color: 0xf0c6a4, roughness: 0.7 })
);
head.position.set(0, 0.85, 0);
head.castShadow = true;
playerRoot.add(head);

const skyline = new THREE.Mesh(
  new THREE.SphereGeometry(160, 20, 14),
  new THREE.MeshBasicMaterial({ color: 0xa8c8ee, side: THREE.BackSide })
);
scene.add(skyline);

const keys = {
  w: false,
  a: false,
  s: false,
  d: false,
  shift: false,
};

const joystickState = {
  active: false,
  pointerId: null,
  x: 0,
  y: 0,
  baseX: 0,
  baseY: 0,
  max: 42,
};

const cameraRig = {
  yaw: 0,
  pitch: 0.46,
  distance: 8.3,
  minDistance: 5,
  maxDistance: 13,
  minPitch: 0.2,
  maxPitch: 1.2,
  dragging: false,
  pointerId: null,
  lastX: 0,
  lastY: 0,
  rotateSpeed: 0.007,
};

const state = {
  paused: false,
  startMs: performance.now(),
  elapsedMs: 0,
  energy: 3,
  fallLimit: -30,
  gameOver: false,
};

function formatTime(ms) {
  const sec = ms / 1000;
  const min = Math.floor(sec / 60);
  const rem = sec - min * 60;
  return `${String(min).padStart(2, "0")}:${rem.toFixed(1).padStart(4, "0")}`;
}

function updateHud() {
  timeEl.textContent = formatTime(state.elapsedMs);
  energyEl.textContent = String(state.energy);
}

function findRoofUnder(position) {
  for (const roof of rooftops) {
    if (
      position.x > roof.xMin + player.radius &&
      position.x < roof.xMax - player.radius &&
      position.z > roof.zMin + player.radius &&
      position.z < roof.zMax - player.radius
    ) {
      return roof;
    }
  }
  return null;
}

function respawn() {
  player.pos.set(0, 6.2, 1.8);
  player.vel.set(0, 0, 0);
  player.onGround = false;
  player.canDoubleJump = true;
  state.energy = Math.max(0, state.energy - 1);
  if (state.energy === 0) {
    state.gameOver = true;
    pauseGame("Out of energy. Press Reset to play again.", false);
  }
}

function pauseGame(message = "Paused", showResume = true) {
  state.paused = true;
  overlay.classList.remove("hidden");
  overlayText.textContent = message;
  resumeBtn.style.display = showResume ? "inline-flex" : "none";
}

function resumeGame() {
  if (state.gameOver) {
    return;
  }
  state.paused = false;
  overlay.classList.add("hidden");
}

function resetGame() {
  state.gameOver = false;
  state.paused = false;
  state.energy = 3;
  state.startMs = performance.now();
  state.elapsedMs = 0;
  overlay.classList.add("hidden");
  player.pos.set(0, 6.2, 1.8);
  player.vel.set(0, 0, 0);
  player.canDoubleJump = true;
}

function applyJump() {
  if (state.paused) {
    return;
  }
  if (player.onGround) {
    player.vel.y = 9.6;
    player.onGround = false;
    player.canDoubleJump = true;
    return;
  }
  if (player.canDoubleJump) {
    player.vel.y = 8.9;
    player.canDoubleJump = false;
  }
}

function inputDir() {
  let x = 0;
  let z = 0;

  if (keys.w) z -= 1;
  if (keys.s) z += 1;
  if (keys.a) x -= 1;
  if (keys.d) x += 1;

  x += joystickState.x;
  z += joystickState.y;

  const vec = new THREE.Vector2(x, z);
  if (vec.lengthSq() > 1) {
    vec.normalize();
  }
  return vec;
}

function updateJoystickVisual() {
  const tx = joystickState.x * joystickState.max;
  const ty = joystickState.y * joystickState.max;
  stick.style.transform = `translate(${tx}px, ${ty}px)`;
}

function handleJoystickMove(clientX, clientY) {
  const dx = clientX - joystickState.baseX;
  const dy = clientY - joystickState.baseY;
  const len = Math.hypot(dx, dy);
  const clamped = Math.min(len, joystickState.max);

  if (len > 0.001) {
    joystickState.x = (dx / len) * (clamped / joystickState.max);
    joystickState.y = (dy / len) * (clamped / joystickState.max);
  } else {
    joystickState.x = 0;
    joystickState.y = 0;
  }

  updateJoystickVisual();
}

canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
});

canvas.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 && e.button !== 2) {
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  cameraRig.dragging = true;
  cameraRig.pointerId = e.pointerId;
  cameraRig.lastX = e.clientX;
  cameraRig.lastY = e.clientY;
});

canvas.addEventListener("pointermove", (e) => {
  if (!cameraRig.dragging || cameraRig.pointerId !== e.pointerId) {
    return;
  }

  const dx = e.clientX - cameraRig.lastX;
  const dy = e.clientY - cameraRig.lastY;

  cameraRig.yaw -= dx * cameraRig.rotateSpeed;
  cameraRig.pitch -= dy * cameraRig.rotateSpeed;
  cameraRig.pitch = THREE.MathUtils.clamp(cameraRig.pitch, cameraRig.minPitch, cameraRig.maxPitch);

  cameraRig.lastX = e.clientX;
  cameraRig.lastY = e.clientY;
});

function stopCameraDrag(pointerId) {
  if (!cameraRig.dragging || cameraRig.pointerId !== pointerId) {
    return;
  }
  cameraRig.dragging = false;
  cameraRig.pointerId = null;
}

canvas.addEventListener("pointerup", (e) => stopCameraDrag(e.pointerId));
canvas.addEventListener("pointercancel", (e) => stopCameraDrag(e.pointerId));
canvas.addEventListener("pointerleave", (e) => stopCameraDrag(e.pointerId));

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    cameraRig.distance += e.deltaY * 0.01;
    cameraRig.distance = THREE.MathUtils.clamp(cameraRig.distance, cameraRig.minDistance, cameraRig.maxDistance);
  },
  { passive: false }
);

joystick.addEventListener("pointerdown", (e) => {
  joystick.setPointerCapture(e.pointerId);
  const rect = joystick.getBoundingClientRect();
  joystickState.active = true;
  joystickState.pointerId = e.pointerId;
  joystickState.baseX = rect.left + rect.width / 2;
  joystickState.baseY = rect.top + rect.height / 2;
  handleJoystickMove(e.clientX, e.clientY);
});

joystick.addEventListener("pointermove", (e) => {
  if (!joystickState.active || joystickState.pointerId !== e.pointerId) {
    return;
  }
  handleJoystickMove(e.clientX, e.clientY);
});

function releaseJoystick(pointerId) {
  if (!joystickState.active || joystickState.pointerId !== pointerId) {
    return;
  }
  joystickState.active = false;
  joystickState.pointerId = null;
  joystickState.x = 0;
  joystickState.y = 0;
  updateJoystickVisual();
}

joystick.addEventListener("pointerup", (e) => releaseJoystick(e.pointerId));
joystick.addEventListener("pointercancel", (e) => releaseJoystick(e.pointerId));
joystick.addEventListener("pointerleave", (e) => releaseJoystick(e.pointerId));

window.addEventListener("keydown", (e) => {
  if (e.repeat) {
    return;
  }
  if (e.code === "KeyW") keys.w = true;
  if (e.code === "KeyA") keys.a = true;
  if (e.code === "KeyS") keys.s = true;
  if (e.code === "KeyD") keys.d = true;
  if (e.code === "ShiftLeft") keys.shift = true;
  if (e.code === "Space") applyJump();
  if (e.code === "Escape") {
    if (state.paused) {
      resumeGame();
    } else {
      pauseGame();
    }
  }
});

window.addEventListener("keyup", (e) => {
  if (e.code === "KeyW") keys.w = false;
  if (e.code === "KeyA") keys.a = false;
  if (e.code === "KeyS") keys.s = false;
  if (e.code === "KeyD") keys.d = false;
  if (e.code === "ShiftLeft") keys.shift = false;
});

jumpBtn.addEventListener("pointerdown", () => applyJump());
sprintBtn.addEventListener("pointerdown", () => {
  player.sprinting = true;
});
sprintBtn.addEventListener("pointerup", () => {
  player.sprinting = false;
});
sprintBtn.addEventListener("pointercancel", () => {
  player.sprinting = false;
});

pauseBtn.addEventListener("click", () => {
  if (state.paused) {
    resumeGame();
  } else {
    pauseGame();
  }
});

resumeBtn.addEventListener("click", () => resumeGame());
resetBtn.addEventListener("click", () => resetGame());

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});

const camLook = new THREE.Vector3();
const camPos = new THREE.Vector3();
const clock = new THREE.Clock();

function step(dt) {
  const dir = inputDir();
  const forwardX = -Math.sin(cameraRig.yaw);
  const forwardZ = -Math.cos(cameraRig.yaw);
  const rightX = Math.cos(cameraRig.yaw);
  const rightZ = -Math.sin(cameraRig.yaw);

  const moveX = rightX * dir.x + forwardX * -dir.y;
  const moveZ = rightZ * dir.x + forwardZ * -dir.y;
  const speed = player.sprinting || keys.shift ? 7.8 : 5.4;
  const accel = player.onGround ? 34 : 13;

  player.vel.x += (moveX * speed - player.vel.x) * Math.min(1, accel * dt);
  player.vel.z += (moveZ * speed - player.vel.z) * Math.min(1, accel * dt);

  player.vel.y -= 19.4 * dt;

  player.pos.x += player.vel.x * dt;
  player.pos.y += player.vel.y * dt;
  player.pos.z += player.vel.z * dt;

  const roof = findRoofUnder(player.pos);
  if (roof && player.pos.y <= roof.yTop + 1.35) {
    player.pos.y = roof.yTop + 1.35;
    player.vel.y = 0;
    player.onGround = true;
    player.canDoubleJump = true;
  } else {
    player.onGround = false;
  }

  if (player.pos.y < state.fallLimit && !state.gameOver) {
    respawn();
  }

  playerRoot.position.copy(player.pos);
  if (dir.lengthSq() > 0.01) {
    const heading = Math.atan2(moveX, moveZ);
    playerRoot.rotation.y = heading;
  }

  const bob = player.onGround ? Math.sin(performance.now() * 0.02) * 0.03 * (Math.abs(player.vel.x) + Math.abs(player.vel.z)) : 0;
  playerRoot.position.y += bob;

  const pitchCos = Math.cos(cameraRig.pitch);
  const camOffsetX = Math.sin(cameraRig.yaw) * cameraRig.distance * pitchCos;
  const camOffsetZ = Math.cos(cameraRig.yaw) * cameraRig.distance * pitchCos;
  const camOffsetY = Math.sin(cameraRig.pitch) * cameraRig.distance + 1.5;

  camLook.copy(player.pos).setY(player.pos.y + 0.9);
  camPos.copy(player.pos).add(new THREE.Vector3(camOffsetX, camOffsetY, camOffsetZ));
  camera.position.lerp(camPos, 1 - Math.exp(-7 * dt));
  camera.lookAt(camLook);
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 1 / 30);

  if (!state.paused) {
    state.elapsedMs = performance.now() - state.startMs;
    step(dt);
    updateHud();
  }

  renderer.render(scene, camera);
}

updateHud();
animate();
