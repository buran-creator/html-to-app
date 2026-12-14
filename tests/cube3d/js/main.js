import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import { setText } from './util.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(devicePixelRatio);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b2233);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100);
camera.position.z = 4;
const tex = new THREE.TextureLoader().load('img/damier.png', () => setText('tex', 'chargée ✓'), undefined, () => setText('tex', 'ERREUR'));
const cube = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff }));
scene.add(cube);
scene.add(new THREE.AmbientLight(0xffffff, 0.5));
const light = new THREE.DirectionalLight(0xffffff, 2.5); light.position.set(3, 4, 5); scene.add(light);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const down = new Set();
addEventListener('keydown', (e) => { down.add(e.code); setText('keys', [...down].join(' ') + ' (dernière : ' + e.key + ')'); });
addEventListener('keyup', (e) => { down.delete(e.code); });
let mx = 0, my = 0;
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement) { mx += e.movementX; my += e.movementY; }
  else { mx = e.clientX; my = e.clientY; }
  setText('mouse', `${Math.round(mx)}, ${Math.round(my)}`);
});
addEventListener('mousedown', (e) => setText('mouse', `clic bouton ${e.button}`));

document.getElementById('lockBtn').onclick = () => {
  const r = renderer.domElement.requestPointerLock && renderer.domElement.requestPointerLock();
  if (r && r.catch) r.catch((err) => setText('pl', 'refusé : ' + err.message));
  if (!renderer.domElement.requestPointerLock) setText('pl', 'API absente');
};
document.addEventListener('pointerlockchange', () => setText('pl', document.pointerLockElement ? 'ACTIF ✓ (Échap pour sortir)' : 'inactif'));
document.addEventListener('pointerlockerror', () => setText('pl', 'erreur pointerlockerror'));
document.getElementById('fsBtn').onclick = () => {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!fn) return setText('fs', 'API absente');
  const p = fn.call(el); if (p && p.catch) p.catch((err) => setText('fs', 'refusé : ' + err.message));
};
document.addEventListener('fullscreenchange', () => setText('fs', document.fullscreenElement ? 'ACTIF ✓' : 'inactif'));
document.addEventListener('webkitfullscreenchange', () => setText('fs', document.webkitFullscreenElement ? 'ACTIF ✓' : 'inactif'));

// Son sans clic : fichier audio local + Web Audio
const audio = new Audio('audio/musique.wav');
audio.loop = true; audio.volume = 0.25;
audio.play().then(() => setText('sound', '<audio> joue sans clic ✓')).catch((e) => setText('sound', '<audio> bloqué : ' + e.name));
const ac = new AudioContext();
setTimeout(() => setText('sound', document.getElementById('sound').textContent + ' · AudioContext : ' + ac.state), 800);
document.getElementById('beepBtn').onclick = () => { const o = ac.createOscillator(); o.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.15); };

setText('pl', 'inactif'); setText('fs', 'inactif');
(function loop(t) {
  cube.rotation.x = t / 1400 + my / 300; cube.rotation.y = t / 1000 + mx / 300;
  if (down.has('ArrowLeft')) cube.position.x -= 0.03;
  if (down.has('ArrowRight')) cube.position.x += 0.03;
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
})(0);
