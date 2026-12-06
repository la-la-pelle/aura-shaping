// Hand Aura: glowing light trails from your fingertips via webcam
// Keys: V = show/hide camera, C = clear trails, H = hide/show help

// ---------- settings to play with ----------
const FADE = 14;          // how fast trails fade (lower = longer trails)
const GLOW = 35;          // glow blur amount
const SMOOTH = 0.45;      // 0..1, higher = snappier, lower = smoother/lazier
const VIDEO_ALPHA = 60;   // 0..255 brightness of the camera behind the aura
const HUE_SPEED = 0.4;    // how fast the colors drift
// fingertip keypoint indices: thumb, index, middle, ring, pinky
const TIPS = [4, 8, 12, 16, 20];
const FINGER_HUE_OFFSET = [0, 40, 80, 120, 160];
// -------------------------------------------

let handPose, video, trails;
let hands = [];
let prev = {};            // last smoothed position per hand+finger
let showVideo = true;
let showHelp = true;
let hueBase = 0;

function preload() {
  handPose = ml5.handPose({ maxHands: 2, flipped: true });
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  colorMode(HSB, 360, 100, 100, 255);

  video = createCapture(VIDEO, { flipped: true });
  video.size(640, 480);
  video.hide();

  trails = createGraphics(windowWidth, windowHeight);
  trails.colorMode(HSB, 360, 100, 100, 255);

  handPose.detectStart(video, (results) => { hands = results; });
}

function draw() {
  background(0);
  hueBase = (hueBase + HUE_SPEED) % 360;

  const fit = videoFit();

  // dim camera feed underneath
  if (showVideo && video.loadedmetadata) {
    tint(255, VIDEO_ALPHA);
    image(video, fit.x, fit.y, fit.w, fit.h);
    noTint();
  }

  // fade the trail layer a little each frame
  trails.erase(FADE, FADE);
  trails.rect(0, 0, width, height);
  trails.noErase();

  const seen = new Set();

  for (const hand of hands) {
    const side = hand.handedness || "hand";

    // soft aura around the palm
    const palm = palmCenter(hand, fit);
    drawPalmGlow(palm.x, palm.y, palm.size, side);

    // fingertip trails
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

      // skip huge jumps (tracking glitches or a hand re-entering)
      if (dist(last.x, last.y, cur.x, cur.y) < width * 0.25) {
        const speed = dist(last.x, last.y, cur.x, cur.y);
        const hue = (hueBase + FINGER_HUE_OFFSET[f] + (side === "Left" ? 180 : 0)) % 360;
        drawGlowStroke(last, cur, hue, speed);
      }
      prev[key] = cur;
    });
  }

  // forget fingers that left the frame so trails don't jump when they return
  for (const key in prev) if (!seen.has(key)) delete prev[key];

  // add the trail layer on top as light
  blendMode(ADD);
  image(trails, 0, 0);
  blendMode(BLEND);

  if (showHelp) drawHelp();
}

function drawGlowStroke(a, b, hue, speed) {
  const ctx = trails.drawingContext;
  const weight = constrain(map(speed, 0, 40, 18, 6), 6, 18); // faster = thinner, like light streaks

  // wide soft outer aura
  ctx.shadowBlur = GLOW;
  ctx.shadowColor = color(hue, 80, 100, 255).toString();
  trails.stroke(hue, 70, 100, 90);
  trails.strokeWeight(weight * 2.2);
  trails.line(a.x, a.y, b.x, b.y);

  // bright core
  ctx.shadowBlur = GLOW * 0.4;
  trails.stroke(hue, 25, 100, 220);
  trails.strokeWeight(weight * 0.5);
  trails.line(a.x, a.y, b.x, b.y);

  ctx.shadowBlur = 0;
}

function drawPalmGlow(x, y, size, side) {
  const hue = (hueBase + (side === "Left" ? 180 : 0)) % 360;
  noStroke();
  blendMode(ADD);
  for (let r = size; r > 0; r -= size / 8) {
    fill(hue, 60, 100, map(r, 0, size, 30, 0));
    circle(x, y, r * 2);
  }
  blendMode(BLEND);
}

// center of the palm = average of wrist and the base of each finger
function palmCenter(hand, fit) {
  const ids = [0, 5, 9, 13, 17];
  let sx = 0, sy = 0;
  for (const i of ids) { sx += hand.keypoints[i].x; sy += hand.keypoints[i].y; }
  const cx = sx / ids.length, cy = sy / ids.length;
  const w = hand.keypoints[0], m = hand.keypoints[9];
  const size = dist(w.x, w.y, m.x, m.y) * fit.s * 1.6;
  return { x: fit.x + cx * fit.s, y: fit.y + cy * fit.s, size };
}

// scale the 640x480 video to cover the whole window, centered
function videoFit() {
  const vw = 640, vh = 480;
  const s = max(width / vw, height / vh);
  return { s, w: vw * s, h: vh * s, x: (width - vw * s) / 2, y: (height - vh * s) / 2 };
}

function drawHelp() {
  noStroke();
  fill(0, 0, 100, 180);
  textSize(14);
  textAlign(LEFT, TOP);
  const status = hands.length ? hands.length + " hand(s)" : "show your hands to the camera";
  text(status + "   |   V camera   C clear   H hide this", 16, 16);
}

function keyPressed() {
  const k = key.toLowerCase();
  if (k === "v") showVideo = !showVideo;
  if (k === "c") trails.clear();
  if (k === "h") showHelp = !showHelp;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  trails = createGraphics(windowWidth, windowHeight);
  trails.colorMode(HSB, 360, 100, 100, 255);
}
