// aura-shaping: drifting, blending aura ribbons from your fingertips via webcam
// Keys: V = camera on/off, C = clear, H = help

// ---------- palette ----------
const AQUA = "#28A99E";
const LIGHT_AQUA = "#9EE5DF";
const CORAL = "#FF6F91";
const TANGERINE = "#FF8E3C";
const WARM_WHITE = "#FAF9F6";
const BG_TEAL = "#0E2B2A";  // deep background, derived from the aqua
const BG_PLUM = "#24142B";  // deep plum the coral blends into

// each finger: [head color, color it melts into down the trail]
// thumb, index, middle, ring, pinky (same on both hands)
const FINGER_COLORS = [
  [AQUA, LIGHT_AQUA],
  [LIGHT_AQUA, CORAL],
  [CORAL, TANGERINE],
  [TANGERINE, CORAL],
  [WARM_WHITE, AQUA],
];

// ---------- settings to play with ----------
const TRAIL_LIFE = 50;     // frames a trail point lives (longer = longer comet tail)
const BODY = 34;           // trail thickness near the fingertip (px)
const SPREAD = 1.8;        // how much wider the trail gets as it fades (1 = no widening)
const BRIGHTNESS = 0.42;   // overall trail intensity
const DRIFT_UP = 0.35;     // how much the trail floats upward as it fades
const DRIFT_SWAY = 0.25;   // gentle sideways sway
const RES = 0.35;          // aura buffer resolution; lower = softer + faster
const VIDEO_ALPHA = 40;    // 0..255 camera visibility
const SMOOTH = 0.3;        // fingertip smoothing, 0..1 (lower = smoother, a little laggier)
// -------------------------------------------

const TIPS = [4, 8, 12, 16, 20];

let handPose, video, aura, actx, ctx;
let hands = [];
let trails = {};
let blobs = [];
let showVideo = true;
let showHelp = true;
let rgb = {};
let sprites = {};

function preload() {
  handPose = ml5.handPose({ maxHands: 2, flipped: true });
}

function setup() {
  pixelDensity(1); // keeps it smooth on retina screens
  createCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  makeAuraBuffer();

  for (const hex of [AQUA, LIGHT_AQUA, CORAL, TANGERINE, WARM_WHITE, BG_TEAL, BG_PLUM]) {
    rgb[hex] = hexToRgb(hex);
  }
  makeSprites();

  // big slow ambient blobs
  [AQUA, CORAL, AQUA, TANGERINE].forEach((c, i) => {
    blobs.push({ c, seed: i * 100, x: random(width), y: random(height) });
  });

  video = createCapture(VIDEO, { flipped: true });
  video.size(640, 480);
  video.hide();
  handPose.detectStart(video, (results) => { hands = results; });
}

function draw() {
  const t = millis() / 1000;
  const fit = videoFit();

  drawBackground();
  drawBlobs(t);

  if (showVideo && video.loadedmetadata) {
    tint(255, VIDEO_ALPHA);
    image(video, fit.x, fit.y, fit.w, fit.h);
    noTint();
  }

  trackFingers(fit);
  updateTrails(t);

  actx.clearRect(0, 0, aura.width, aura.height);
  drawRibbons(t);

  // layer the soft aura over everything
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(aura.elt, 0, 0, width, height);
  ctx.restore();

  drawFingertipLights();
  if (showHelp) drawHelp();
}

// ---------- tracking ----------

function trackFingers(fit) {
  for (const k in trails) trails[k].active = false;

  for (const hand of hands) {
    const side = hand.handedness || "hand";
    TIPS.forEach((tipIndex, f) => {
      const kp = hand.keypoints[tipIndex];
      if (!kp) return;
      const key = side + f;
      const target = { x: fit.x + kp.x * fit.s, y: fit.y + kp.y * fit.s };

      let tr = trails[key];
      if (!tr) tr = trails[key] = { f, pts: [], head: target };

      const head = {
        x: lerp(tr.head.x, target.x, SMOOTH),
        y: lerp(tr.head.y, target.y, SMOOTH),
      };
      const dx = head.x - tr.head.x, dy = head.y - tr.head.y;

      // big jump = tracking glitch or hand re-entering: restart this trail
      if (Math.hypot(dx, dy) > width * 0.25) tr.pts = [];

      tr.head = head;
      tr.active = true;
      // only lay down a new point once the finger has moved a bit; a still finger
      // lets its tail drift away and shrink back to the glowing tip
      const last = tr.pts[0];
      if (!last || Math.hypot(head.x - last.x, head.y - last.y) > 3) {
        tr.pts.unshift({ x: head.x, y: head.y, vx: dx * 0.05, vy: dy * 0.05, age: 0 });
      }
    });
  }
}

function updateTrails(t) {
  for (const key in trails) {
    const tr = trails[key];
    for (const p of tr.pts) {
      // one gentle sway per trail (not per point) keeps the shape smooth
      const sway = (noise(tr.f * 7 + key.length, t * 0.3) - 0.5) * DRIFT_SWAY;
      p.vx = p.vx * 0.92 + sway * 0.1;
      p.vy = p.vy * 0.92 - DRIFT_UP * 0.04;
      p.x += p.vx;
      p.y += p.vy;
      p.age++;
    }
    while (tr.pts.length && tr.pts[tr.pts.length - 1].age > TRAIL_LIFE) tr.pts.pop();
    if (!tr.active && tr.pts.length === 0) delete trails[key];
  }
}

// ---------- drawing ----------

function drawBackground() {
  const g = ctx.createRadialGradient(width * 0.3, height * 0.4, 0, width * 0.5, height * 0.5, max(width, height) * 0.8);
  g.addColorStop(0, BG_TEAL);
  g.addColorStop(1, BG_PLUM);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
}

function drawBlobs(t) {
  // hands gently pull the ambient aura toward them
  let pull = null;
  const live = Object.values(trails).filter((tr) => tr.active);
  if (live.length) {
    pull = { x: 0, y: 0 };
    for (const tr of live) { pull.x += tr.head.x; pull.y += tr.head.y; }
    pull.x /= live.length; pull.y /= live.length;
  }

  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const R = min(width, height) * 0.45;
  for (const b of blobs) {
    let tx = noise(b.seed, t * 0.05) * width;
    let ty = noise(b.seed + 50, t * 0.05) * height;
    if (pull) { tx = lerp(tx, pull.x, 0.12); ty = lerp(ty, pull.y, 0.12); }
    b.x = lerp(b.x, tx, 0.02);
    b.y = lerp(b.y, ty, 0.02);

    const c = rgb[b.c];
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, R);
    g.addColorStop(0, rgba(c, 0.24));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(b.x - R, b.y - R, R * 2, R * 2);
  }
  ctx.restore();
}

function drawRibbons(t) {
  actx.save();
  actx.scale(RES, RES);
  actx.globalCompositeOperation = "screen";

  for (const key in trails) {
    const tr = trails[key];
    // start the trail at the live fingertip so it is always attached
    const raw = tr.active ? [{ x: tr.head.x, y: tr.head.y, age: 0 }, ...tr.pts] : tr.pts;
    if (raw.length < 2) continue;
    const path = chaikin(chaikin(raw)); // round off corners from tracking jitter

    const [hexA, hexB] = FINGER_COLORS[tr.f];
    const breathe = noise(tr.f * 10, t * 0.2) * 0.4;
    const spA = sprites[hexA], spB = sprites[hexB];

    // walk the smoothed path and stamp soft glows at even spacing
    let carry = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      let d = carry;
      while (d <= segLen) {
        const u = segLen ? d / segLen : 0;
        const age = a.age + (b.age - a.age) * u;
        const k = Math.min(1, age / TRAIL_LIFE); // 0 at fingertip, 1 at tail
        const x = a.x + (b.x - a.x) * u;
        const y = a.y + (b.y - a.y) * u;
        const r = BODY * (0.6 + k * (SPREAD - 0.6));
        const alpha = Math.pow(1 - k, 1.6) * BRIGHTNESS;
        const melt = Math.min(1, k * 1.2 + breathe);

        actx.globalAlpha = alpha * (1 - melt);
        actx.drawImage(spA, x - r, y - r, r * 2, r * 2);
        actx.globalAlpha = alpha * melt;
        actx.drawImage(spB, x - r, y - r, r * 2, r * 2);

        d += Math.max(2, r * 0.3);
      }
      carry = d - segLen;
    }
  }
  actx.restore();
}

// corner-cutting smoothing; also smooths the age values
function chaikin(pts) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1];
    out.push({ x: p.x * 0.75 + q.x * 0.25, y: p.y * 0.75 + q.y * 0.25, age: p.age * 0.75 + q.age * 0.25 });
    out.push({ x: p.x * 0.25 + q.x * 0.75, y: p.y * 0.25 + q.y * 0.75, age: p.age * 0.25 + q.age * 0.75 });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// one soft round glow image per palette color, reused for every stamp
function makeSprites() {
  for (const hex of [AQUA, LIGHT_AQUA, CORAL, TANGERINE, WARM_WHITE]) {
    const c = rgb[hex];
    const cv = document.createElement("canvas");
    cv.width = cv.height = 64;
    const g = cv.getContext("2d");
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, rgba(c, 1));
    grad.addColorStop(0.4, rgba(c, 0.55));
    grad.addColorStop(1, rgba(c, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    sprites[hex] = cv;
  }
}

function drawFingertipLights() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const key in trails) {
    const tr = trails[key];
    if (!tr.active) continue;
    const c = rgb[FINGER_COLORS[tr.f][0]];
    const { x, y } = tr.head;

    const halo = ctx.createRadialGradient(x, y, 0, x, y, 40);
    halo.addColorStop(0, rgba(c, 0.7));
    halo.addColorStop(0.35, rgba(c, 0.3));
    halo.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(x - 40, y - 40, 80, 80);

    const core = ctx.createRadialGradient(x, y, 0, x, y, 9);
    core.addColorStop(0, "rgba(255,255,255,1)");
    core.addColorStop(0.5, rgba(mix(c, { r: 255, g: 255, b: 255 }, 0.6), 0.8));
    core.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = core;
    ctx.fillRect(x - 9, y - 9, 18, 18);
  }
  ctx.restore();
}

function drawHelp() {
  noStroke();
  fill(250, 180);
  textSize(14);
  textAlign(LEFT, TOP);
  const status = hands.length ? hands.length + " hand(s)" : "show your hands to the camera";
  text(status + "   |   V camera   C clear   H hide this", 16, 16);
}

// ---------- helpers ----------

function makeAuraBuffer() {
  aura = createGraphics(Math.ceil(width * RES), Math.ceil(height * RES));
  aura.pixelDensity(1);
  actx = aura.drawingContext;
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function mix(a, b, k) {
  return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k };
}

function rgba(c, a) {
  return `rgba(${c.r | 0},${c.g | 0},${c.b | 0},${Math.max(0, Math.min(1, a))})`;
}

function videoFit() {
  const vw = 640, vh = 480;
  const s = max(width / vw, height / vh);
  return { s, w: vw * s, h: vh * s, x: (width - vw * s) / 2, y: (height - vh * s) / 2 };
}

function keyPressed() {
  const k = key.toLowerCase();
  if (k === "v") showVideo = !showVideo;
  if (k === "c") { trails = {}; aura.clear(); }
  if (k === "h") showHelp = !showHelp;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  makeAuraBuffer();
}
