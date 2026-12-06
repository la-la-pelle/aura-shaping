// aura-shaping: gradient orbs that bubble off your fingertips via webcam
// Keys: V = camera on/off, B = light/night background, C = clear orbs, H = help

// ---------- palette ----------
const AQUA = "#28A99E";
const LIGHT_AQUA = "#9EE5DF";
const CORAL = "#FF6F91";
const TANGERINE = "#FF8E3C";
const WARM_WHITE = "#FAF9F6";
const NIGHT = "#0F2F2C"; // deep teal for night mode, derived from the aqua

// gradient pairs [inner, outer] with weights, so aqua leads and coral/tangerine accent
const ORB_STYLES = [
  { a: AQUA,       b: LIGHT_AQUA, w: 30 },
  { a: LIGHT_AQUA, b: AQUA,       w: 20 },
  { a: LIGHT_AQUA, b: WARM_WHITE, w: 15 },
  { a: CORAL,      b: TANGERINE,  w: 12 },
  { a: TANGERINE,  b: CORAL,      w: 8  },
  { a: LIGHT_AQUA, b: CORAL,      w: 10 }, // iridescent mix
  { a: AQUA,       b: TANGERINE,  w: 5  },
];

// ---------- settings to play with ----------
const MAX_ORBS = 450;      // cap for performance
const ORB_MIN = 6;         // smallest orb radius
const ORB_MAX = 34;        // largest orb radius
const LIFE_MIN = 50;       // frames an orb lives (min)
const LIFE_MAX = 130;      // frames an orb lives (max)
const BUOYANCY = 0.25;     // how much orbs float upward
const SMOOTH = 0.45;       // fingertip smoothing, 0..1
const VIDEO_ALPHA = 70;    // 0..255 camera visibility
// -------------------------------------------

const TIPS = [4, 8, 12, 16, 20]; // thumb, index, middle, ring, pinky

let handPose, video;
let hands = [];
let prev = {};
let orbs = [];
let showVideo = true;
let showHelp = true;
let nightMode = false;
let ctx;

function preload() {
  handPose = ml5.handPose({ maxHands: 2, flipped: true });
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  video = createCapture(VIDEO, { flipped: true });
  video.size(640, 480);
  video.hide();
  handPose.detectStart(video, (results) => { hands = results; });
}

function draw() {
  background(nightMode ? NIGHT : WARM_WHITE);
  const fit = videoFit();

  if (showVideo && video.loadedmetadata) {
    tint(255, VIDEO_ALPHA);
    image(video, fit.x, fit.y, fit.w, fit.h);
    noTint();
  }

  const seen = new Set();

  for (const hand of hands) {
    const side = hand.handedness || "hand";
    const palm = palmCenter(hand, fit);
    drawPalmHalo(palm.x, palm.y, palm.size);

    TIPS.forEach((tipIndex, f) => {
      const kp = hand.keypoints[tipIndex];
      if (!kp) return;
      const key = side + f;
      seen.add(key);

      const target = { x: fit.x + kp.x * fit.s, y: fit.y + kp.y * fit.s };
      const last = prev[key];
      if (!last) { prev[key] = target; return; }

      const cur = {
        x: lerp(last.x, target.x, SMOOTH),
        y: lerp(last.y, target.y, SMOOTH),
      };
      const dx = cur.x - last.x, dy = cur.y - last.y;
      const speed = Math.hypot(dx, dy);

      if (speed < width * 0.25) emitOrbs(last, cur, dx, dy, speed);
      prev[key] = cur;
    });
  }
  for (const key in prev) if (!seen.has(key)) delete prev[key];

  updateAndDrawOrbs();
  if (showHelp) drawHelp();
}

// ---------- orbs ----------

function emitOrbs(a, b, dx, dy, speed) {
  // slow hands: occasional big lazy bubbles. fast hands: streams of smaller ones
  const chance = constrain(speed / 6, 0.12, 1);
  if (random() > chance) return;

  const count = constrain(Math.ceil(speed / 16), 1, 4);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 1 : i / (count - 1);
    const sizeBias = constrain(map(speed, 0, 40, 1, 0.35), 0.35, 1);
    const style = pickStyle();
    orbs.push({
      x: lerp(a.x, b.x, t) + random(-4, 4),
      y: lerp(a.y, b.y, t) + random(-4, 4),
      vx: dx * 0.12 + random(-0.6, 0.6),
      vy: dy * 0.12 + random(-0.6, 0.6),
      r: random(ORB_MIN, ORB_MAX) * sizeBias + ORB_MIN * 0.5,
      age: 0,
      life: random(LIFE_MIN, LIFE_MAX),
      wobble: random(TWO_PI),
      c1: hexToRgb(style.a),
      c2: hexToRgb(style.b),
    });
  }
  if (orbs.length > MAX_ORBS) orbs.splice(0, orbs.length - MAX_ORBS);
}

function updateAndDrawOrbs() {
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i];
    o.age++;
    if (o.age > o.life) { orbs.splice(i, 1); continue; }

    o.vx *= 0.96;
    o.vy = o.vy * 0.96 - BUOYANCY * 0.05;
    o.x += o.vx + Math.sin(o.wobble + o.age * 0.06) * 0.35;
    o.y += o.vy;

    const t = o.age / o.life;
    // quick swell in, slow fade out
    const grow = t < 0.15 ? easeOut(t / 0.15) : 1 + (t - 0.15) * 0.25;
    const alpha = t < 0.15 ? t / 0.15 : 1 - easeIn((t - 0.15) / 0.85);
    drawOrb(o.x, o.y, o.r * grow, o.c1, o.c2, alpha);
  }
}

function drawOrb(x, y, r, c1, c2, a) {
  if (r <= 0.5 || a <= 0.01) return;

  // soft outer glow
  const halo = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 1.9);
  halo.addColorStop(0, rgba(c1, 0.22 * a));
  halo.addColorStop(1, rgba(c1, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
  ctx.fill();

  // body: light source top-left, color deepening toward the edge
  const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  body.addColorStop(0, rgba({ r: 255, g: 255, b: 255 }, 0.9 * a));
  body.addColorStop(0.3, rgba(c1, 0.8 * a));
  body.addColorStop(0.85, rgba(c2, 0.55 * a));
  body.addColorStop(1, rgba(c2, 0.2 * a));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // thin bubble rim
  ctx.strokeStyle = rgba(c2, 0.6 * a);
  ctx.lineWidth = Math.max(1, r * 0.06);
  ctx.stroke();

  // specular highlight
  ctx.fillStyle = rgba({ r: 255, g: 255, b: 255 }, 0.75 * a);
  ctx.beginPath();
  ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.18, r * 0.11, -0.6, 0, Math.PI * 2);
  ctx.fill();
}

function drawPalmHalo(x, y, size) {
  const c = hexToRgb(LIGHT_AQUA);
  const g = ctx.createRadialGradient(x, y, 0, x, y, size);
  g.addColorStop(0, rgba(c, nightMode ? 0.35 : 0.45));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fill();
}

// ---------- helpers ----------

function pickStyle() {
  const total = ORB_STYLES.reduce((s, o) => s + o.w, 0);
  let n = random(total);
  for (const s of ORB_STYLES) { if ((n -= s.w) <= 0) return s; }
  return ORB_STYLES[0];
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgba(c, a) {
  return `rgba(${c.r},${c.g},${c.b},${Math.max(0, Math.min(1, a))})`;
}

function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
function easeIn(t) { return t * t; }

function palmCenter(hand, fit) {
  const ids = [0, 5, 9, 13, 17];
  let sx = 0, sy = 0;
  for (const i of ids) { sx += hand.keypoints[i].x; sy += hand.keypoints[i].y; }
  const w = hand.keypoints[0], m = hand.keypoints[9];
  const size = dist(w.x, w.y, m.x, m.y) * fit.s * 1.6;
  return { x: fit.x + (sx / ids.length) * fit.s, y: fit.y + (sy / ids.length) * fit.s, size };
}

function videoFit() {
  const vw = 640, vh = 480;
  const s = max(width / vw, height / vh);
  return { s, w: vw * s, h: vh * s, x: (width - vw * s) / 2, y: (height - vh * s) / 2 };
}

function drawHelp() {
  noStroke();
  fill(nightMode ? 250 : 40, 200);
  textSize(14);
  textAlign(LEFT, TOP);
  const status = hands.length ? hands.length + " hand(s)" : "show your hands to the camera";
  text(status + "   |   V camera   B light/night   C clear   H hide this", 16, 16);
}

function keyPressed() {
  const k = key.toLowerCase();
  if (k === "v") showVideo = !showVideo;
  if (k === "b") nightMode = !nightMode;
  if (k === "c") orbs = [];
  if (k === "h") showHelp = !showHelp;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
