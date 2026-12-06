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
const TRAIL_LEN = 70;      // how long each trail is
const STRANDS = 3;         // intertwined ribbons per finger
const WAVE = 0.12;         // how tightly strands twist (lower = longer, silkier waves)
const UNRAVEL = 45;        // how far strands spread apart toward the tail
const FLOW = 0.7;          // strength of the drifting smoke motion
const RES = 0.35;          // aura buffer resolution; lower = softer + faster
const VIDEO_ALPHA = 40;    // 0..255 camera visibility
const SMOOTH = 0.45;       // fingertip smoothing, 0..1
// -------------------------------------------

const TIPS = [4, 8, 12, 16, 20];

let handPose, video, aura, actx, ctx;
let hands = [];
let trails = {};
let blobs = [];
let showVideo = true;
let showHelp = true;
let rgb = {};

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
      tr.pts.unshift({ x: head.x, y: head.y, vx: dx * 0.08, vy: dy * 0.08, age: 0 });
    });
  }
}

function updateTrails(t) {
  for (const key in trails) {
    const tr = trails[key];
    for (const p of tr.pts) {
      // flow field makes the trail drift and curl like smoke
      const a = noise(p.x * 0.0015, p.y * 0.0015, t * 0.1) * TWO_PI * 2;
      p.vx = p.vx * 0.95 + Math.cos(a) * FLOW * 0.08;
      p.vy = p.vy * 0.95 + Math.sin(a) * FLOW * 0.08 - 0.02;
      p.x += p.vx;
      p.y += p.vy;
      p.age++;
    }
    while (tr.pts.length > TRAIL_LEN) tr.pts.pop();
    // when the finger leaves, the trail keeps drifting and burns down from the head
    if (!tr.active) tr.pts.shift();
    if (!tr.active && tr.pts.length < 2) delete trails[key];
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
  actx.globalCompositeOperation = "screen"; // blends colors without blowing out to white
  actx.lineCap = "round";
  actx.lineJoin = "round";

  for (const key in trails) {
    const tr = trails[key];
    const pts = tr.pts;
    if (pts.length < 3) continue;

    const [hexA, hexB] = FINGER_COLORS[tr.f];
    const nextB = FINGER_COLORS[(tr.f + 1) % 5][1];
    // colors slowly breathe between their pair so it never looks static
    const blend = noise(tr.f * 10, t * 0.2);
    const cA = rgb[hexA], cB = rgb[hexB], cN = rgb[nextB];
    const strandColors = [
      [cA, mix(cA, cB, blend)],
      [mix(cA, cB, 0.5), cB],
      [cA, mix(cB, cN, blend)],
    ];

    for (let s = 0; s < STRANDS; s++) {
      const path = strandPath(pts, s, t);
      const head = path[0], tail = path[path.length - 1];
      const [c1, c2] = strandColors[s % strandColors.length];

      const grad = actx.createLinearGradient(head.x, head.y, tail.x, tail.y);
      grad.addColorStop(0, rgba(c1, 0.75));
      grad.addColorStop(0.5, rgba(mix(c1, c2, 0.6), 0.5));
      grad.addColorStop(1, rgba(c2, 0));

      // wide hazy pass
      actx.strokeStyle = grad;
      actx.globalAlpha = 0.25;
      actx.lineWidth = 36 - s * 7;
      tracePath(path);
      actx.stroke();

      // fine luminous thread
      actx.globalAlpha = 0.5;
      actx.lineWidth = 2;
      actx.stroke();
    }
  }
  actx.restore();
}

// offsets each strand sideways with a travelling wave so they twist around each other
function strandPath(pts, s, t) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[Math.min(i + 1, n - 1)];
    const r = pts[Math.max(i - 1, 0)];
    let nx = -(q.y - r.y), ny = q.x - r.x;
    const len = Math.hypot(nx, ny) || 1;
    nx /= len; ny /= len;
    const k = i / (n - 1);
    const amp = 3 + k * UNRAVEL;
    const off = Math.sin(i * WAVE - t * 1.2 + s * 2.1) * amp;
    out.push({ x: p.x + nx * off, y: p.y + ny * off });
  }
  return out;
}

function tracePath(path) {
  actx.beginPath();
  actx.moveTo(path[0].x, path[0].y);
  for (let i = 1; i < path.length - 1; i++) {
    const mx = (path[i].x + path[i + 1].x) / 2;
    const my = (path[i].y + path[i + 1].y) / 2;
    actx.quadraticCurveTo(path[i].x, path[i].y, mx, my);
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

    const halo = ctx.createRadialGradient(x, y, 0, x, y, 34);
    halo.addColorStop(0, rgba(c, 0.55));
    halo.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(x - 34, y - 34, 68, 68);

    const core = ctx.createRadialGradient(x, y, 0, x, y, 7);
    core.addColorStop(0, "rgba(255,255,255,0.95)");
    core.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = core;
    ctx.fillRect(x - 7, y - 7, 14, 14);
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
