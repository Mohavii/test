'use strict';
/* A bouquet from equations. No images, no 3D models, no fonts, no libraries.
   Everything is painted with tiny text that says "I love you" in every language.
   1. fft()      radix-2 Cooley-Tukey, used for every smoothing step below
   2. lettering  low-passed Fourier series -> inverse FFT -> outline
   3. petals     midribs that curl by phi(v) = a + b v^1.4, with FFT-smoothed ruffles
   4. drawing    WebGL2: shadow pass, lit pass, then the pass that turns it into text */

const {PI, sin, cos, exp, sqrt, abs, max, min, tanh, pow, hypot} = Math;
const mix = (a, b, t) => a + (b - a) * t;

let seed = 20;                                   // same bouquet every time
const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const gauss = () => sqrt(-2 * Math.log(1 - rnd())) * cos(2 * PI * rnd());

/* ---------- 1. FFT ---------- */
const twiddle = {};
function fft(re, im, inverse) {
  const n = re.length;
  const w = twiddle[n] || (twiddle[n] = [Float64Array.from({length: n / 2}, (_, i) => cos(2 * PI * i / n)),
                                         Float64Array.from({length: n / 2}, (_, i) => sin(2 * PI * i / n))]);
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const s = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, st = n / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const c = w[0][k * st], d = s * w[1][k * st], a = i + k, b = a + h;
      const x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
function fft2(re, im, n, inverse) {
  for (let y = 0; y < n; y++) fft(re.subarray(y * n, y * n + n), im.subarray(y * n, y * n + n), inverse);
  const a = new Float64Array(n), b = new Float64Array(n);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { a[y] = re[y * n + x]; b[y] = im[y * n + x]; }
    fft(a, b, inverse);
    for (let y = 0; y < n; y++) { re[y * n + x] = a[y]; im[y * n + x] = b[y]; }
  }
}
const freq = (i, n) => i < n / 2 ? i : i - n;
/* White noise -> FFT -> keep low frequencies -> inverse FFT = a smooth random curve */
function smoothCurve(n, cutoff) {
  const re = Float64Array.from({length: n}, gauss), im = new Float64Array(n);
  fft(re, im);
  for (let i = 0; i < n; i++) { const g = i ? exp(-((freq(i, n) / cutoff) ** 2)) : 0; re[i] *= g; im[i] *= g; }
  fft(re, im, true);
  const rms = sqrt(re.reduce((s, v) => s + v * v, 0) / n);
  return t => { t = ((t % 1) + 1) % 1 * n; const i = t | 0; return mix(re[i], re[(i + 1) % n], t - i) / rms; };
}
/* The same thing in 2D; cx and cy differ, so the grain runs along the petal */
function smoothField(n, cx, cy) {
  const re = Float64Array.from({length: n * n}, gauss), im = new Float64Array(n * n);
  fft2(re, im, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const g = x || y ? exp(-((freq(x, n) / cx) ** 2) - (freq(y, n) / cy) ** 2) : 0;
    re[y * n + x] *= g; im[y * n + x] *= g;
  }
  fft2(re, im, n, true);
  const rms = sqrt(re.reduce((s, v) => s + v * v, 0) / n / n);
  return re.map(v => v / rms);
}

/* ---------- 2. Lettering ---------- */
/* z(t) = sum c_k e^(2 pi i k t), added to the current path */
function trace(pen, curves, n, x, y, scale) {
  for (const c of curves) {
    const K = (c.length / 2 - 1) / 2, re = new Float64Array(n), im = new Float64Array(n);
    for (let k = -K; k <= K; k++) { const i = (k + n) % n; re[i] = c[(k + K) * 2] / 2e4 * n; im[i] = c[(k + K) * 2 + 1] / 2e4 * n; }
    fft(re, im, true);
    for (let i = 0; i < n; i++) pen[i ? 'lineTo' : 'moveTo'](x + re[i] * scale, y - im[i] * scale);
    pen.closePath();
  }
}
/* Running text: rows of one-line phrases, spaced to fill each row exactly so it can repeat */
const ROWS = 16, ROW_W = 2048, ROW_H = 32;
function runningText() {
  const c = Object.assign(document.createElement('canvas'), {width: ROW_W, height: ROW_H * ROWS}), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff';
  let next = 0;
  for (let row = 0; row < ROWS; row++) {
    const line = []; let used = 0;
    for (;;) {
      const [x0, x1, y0, y1] = LETTERS[next % LETTERS.length][2], s = min(27, 29 / (y1 - y0)), w = (x1 - x0) * s;
      if (used + w + 14 > ROW_W) break;
      line.push([LETTERS[next % LETTERS.length], s, w]); used += w + 14; next++;
    }
    const gap = 14 + (ROW_W - used) / line.length; let x = gap / 2;
    for (const [p, s, w] of line) {
      const [x0, , y0, y1] = p[2];
      g.beginPath(); trace(g, p[3], 64, x - x0 * s, (row + .5) * ROW_H + (y0 + y1) / 2 * s, s); g.fill('nonzero');
      x += w + gap;
    }
  }
  return c;
}

/* ---------- 3. Geometry ---------- */
const V = {
  add: (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => V.mul(a, 1 / (hypot(...a) || 1)),
};
const verts = [], index = [];                    // pos3 normal3 uv2 extra2 kind ring shade tone closed3 delay
const FLOATS = 18;
let count = 0;
/* Any surface f(u, v) with u in [-1, 1] and v in [0, 1]; normals from partial derivatives */
let delay = 0;                                  // seconds into the intro when the current part starts
function surface(nu, nv, f, info, closed = f) {  // closed(u, v): where the point sits before the flower opens
  const base = count, e = 1e-3;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu * 2 - 1, v = j / nv, p = f(u, v);
    const m = max(.004, min(.996, v)), v0 = m - e, v1 = m + e;   // stay off the poles
    const uu = V.add(f(u + e, m), f(u - e, m), -1), vv = V.add(f(u, v1), f(u, v0), -1);
    const q = info(u, v, p);
    verts.push(...p, ...V.norm(V.cross(uu, vv)), u, v, ...q, ...(closed === f ? p : closed(u, v)), delay);
    count++;
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = base + j * (nu + 1) + i, b = a + nu + 1; index.push(a, a + 1, b, b, a + 1, b + 1);
  }
}
const hearts = [], heads = [];                               // where the lilies sit, so fillers can avoid them
const LILY = 0, GREEN = 1, SILK = 2, PAPER = 3, BLOSSOM = 4, FALLING = 5;
const FLOWERS = 9, GOLDEN = PI * (3 - sqrt(5));
const BIND = [0, -3.15, 0];

function tube(path, radius, nu, nv, info, closed) {
  surface(nu, nv, (u, t) => {
    const a = V.norm(V.add(path(min(1, t + .002)), path(max(0, t - .002)), -1));
    const n = V.norm(V.cross(a, [0, 0, 1])), b = V.cross(a, n), r = radius(t), w = -u * PI;
    return V.add(V.add(path(t), n, r * cos(w)), b, r * sin(w));
  }, (u, t) => info(t), closed);
}

/* Lily: six tepals. Each midrib is a curve whose angle from the flower axis grows with v,
   phi(v) = a + b v^1.4, so it leaves the throat steeply and curls back past the horizontal. */
function lily(place, size, tone) {
  const turn = rnd() * PI;
  for (let p = 0; p < 6; p++) {
    const inner = p % 2, th = turn + p * PI / 3 + (rnd() - .5) * .10, c = cos(th), s = sin(th);
    const L = (inner ? 1.10 : 1.14) * size * mix(.95, 1.05, rnd()), a = inner ? .30 : .38, b = mix(1.45, 1.95, rnd());
    const edge = smoothCurve(64, 5), sway = smoothCurve(64, 2), start = rnd(), W = (inner ? .43 : .32) * size;
    const tepal = (phi, wide) => {
      const N = 60, rib = [[.05 * size, 0]];
      for (let i = 0; i < N; i++) { const f = phi((i + .5) / N); rib.push([rib[i][0] + sin(f) * L / N, rib[i][1] + cos(f) * L / N]); }
      return (u, v) => {
      v = max(0, min(1, v));
      const i = min(N - 1, v * N | 0), f = v * N - i, r = mix(rib[i][0], rib[i + 1][0], f), y = mix(rib[i][1], rib[i + 1][1], f), g = phi(v);
      const half = wide * W * pow(v + .02, .62) * pow(1 - v, .62) + .015, across = u * half + .05 * v * v * sway(start + v * .3);
      const up = half * .34 * u * u - .022 * exp(-((u / .13) ** 2)) * (1 - v) + .022 * u * u * edge(start + v * .5 + (u > 0 ? .5 : 0)) * v;
      const R = r - cos(g) * up, Y = y + sin(g) * up;        // the trough of the tepal, along its normal
      return place(R * c - across * s, Y, R * s + across * c);
      };
    };
    // Open flower, and the bud it unfolds from: phi swings from outward to inward, so the tips meet
    surface(16, 34, tepal(v => a + b * pow(v, 1.4), 1), (u, v) => [0, 0, LILY, inner, mix(.55, 1, min(1, v * 3)), tone], tepal(v => .30 * cos(PI * v), .62));
  }
  const hidden = () => place(0, .1, 0);
  for (let j = 0; j < 7; j++) {                    // six stamens and a pistil
    const pistil = j == 6, th = turn + (j + .5) * PI / 3, out = pistil ? .05 : .30, tall = (pistil ? .84 : .70) * size;
    const line = t => { const x = (pistil ? out * t : .03 + out * pow(t, 1.8)) * size; return place(x * cos(th), tall * t, x * sin(th)); };
    tube(t => line(1 - t), () => pistil ? .022 : .014, 6, 10, () => [0, 0, BLOSSOM, 2, 1, 1], hidden);
    const tip = line(1), l = pistil ? .035 : .085, w = pistil ? .045 : .030, d = [-sin(th), 0, cos(th)];
    surface(8, 6, (u, v) => { const m = sin(PI * v), x = w * m * cos(-u * PI), y = w * m * sin(-u * PI), z = -l * cos(PI * v);
      return [tip[0] + d[0] * z + d[2] * x, tip[1] + y, tip[2] + d[2] * z - d[0] * x]; }, () => [0, 0, BLOSSOM, pistil ? 2 : 1, 1, 1], hidden);
  }
}

/* A closed bud: a six-sided spindle */
function bud(k) {
  const az = [2.5, .75, 3.7, 5.6][k], out = [cos(az), 0, sin(az)], base = [out[0] * 1.75, -.15 + (k % 2) * .25 - out[2] * .2, out[2] * 1.6];
  const Y = V.norm([out[0] * .45, 1, out[2] * .45]), X = V.norm(V.add(out, Y, -V.dot(out, Y))), Z = V.cross(X, Y), tone = rnd();
  surface(36, 20, (u, v) => { const a = -u * PI, w = (.03 + .15 * pow(sin(PI * pow(max(0, min(1, v)), .8)), 1.1)) * (1 + .09 * cos(6 * a));
    return [0, 1, 2].map(i => base[i] + X[i] * w * cos(a) + Y[i] * v * .95 + Z[i] * w * sin(a)); }, (u, v) => [0, 0, BLOSSOM, 3, 1, v]);
  const mid = V.add([base[0] * .62, base[1], base[2] * .62], [0, -1.3, 0]);
  tube(t => [0, 1, 2].map(i => (1 - t) ** 2 * base[i] + 2 * t * (1 - t) * mid[i] + t * t * BIND[i]), () => .038, 8, 24, t => [0, 0, GREEN, 0, 1 - .6 * t, tone]);
}

function flower(k) {
  const rad = 1.72 * sqrt((k + .25) / FLOWERS), az = k * GOLDEN + PI / 2;   // Vogel's sunflower spiral
  const out = [cos(az), 0, sin(az)];
  const at = [out[0] * rad, -.32 * rad * rad - .30 * out[2] * rad + .12 + (rnd() - .5) * .16, out[2] * rad];
  heads.push(at);
  const Y = V.norm([out[0] * rad * .42, 1, out[2] * rad * .42 + .75]);
  const X = V.norm(V.add(out, Y, -V.dot(out, Y))), Z = V.cross(X, Y);
  const place = (x, y, z) => [0, 1, 2].map(i => at[i] + X[i] * x + Y[i] * y + Z[i] * z);
  const size = mix(1.18, 1.30, rnd()), tone = rnd();

  hearts.push(...place(0, .35 * size, 0));
  lily(place, size, tone);

  /* Stem: a Bezier curve through the ribbon, swept by a circle */
  const tie = V.add(BIND, [out[0] * rad * .13, 0, out[2] * rad * .13]);
  const end = [-out[0] * rad * .25 + (rnd() - .5) * .2, -4.35 - rnd() * .22, -out[2] * rad * .3 + (rnd() - .5) * .2];
  const mid = V.add([at[0] * .66, at[1] - .8, at[2] * .66], Y, -.6), wob = smoothCurve(64, 3);
  const path = t => {
    if (t < .7) { const s = t / .7, q = 1 - s;
      const c = V.add(tie, V.add(tie, end, -1), .5);
      return [0, 1, 2].map(i => q ** 3 * at[i] + 3 * q * q * s * mid[i] + 3 * q * s * s * c[i] + s ** 3 * tie[i] + (i == 1 ? 0 : .03 * wob(t + i * .3) * sin(PI * s)));
    }
    return V.add(tie, V.add(end, tie, -1), (t - .7) / .3);
  };
  tube(path, () => .052, 10, 44, t => [0, 0, GREEN, 0, t < .7 ? mix(.95, .4, t / .7) : .8, tone]);
}

function leaf(k, n) {
  const az = k / n * 2 * PI + rnd() * .5, out = [cos(az), 0, sin(az)], side = [-out[2], 0, out[0]];
  const len = mix(2.5, 3.3, rnd()), reach = mix(.45, .95, rnd()), twist = (rnd() - .5) * 1.4, w = mix(.26, .36, rnd());
  const wave = smoothCurve(64, 4), tone = rnd();
  surface(12, 48, (u, t) => {
    t = max(0, min(1, t));
    const c = V.add(V.add(BIND, out, .2 + reach * pow(t, 1.5)), [0, 1, 0], len * (t - .32 * t ** 3) - .1);
    const tw = twist * t, s = V.add(V.mul(side, cos(tw)), [0, 1, 0], sin(tw) * .7);
    const half = w * 1.9 * pow(t + .02, .5) * pow(1 - t, .75);
    return V.add(V.add(c, s, u * half), V.add(V.mul(out, -.8), [0, 1, 0], .5), half * .42 * u * u + .035 * u * u * wave(t * .7 + u * .06));
  }, (u, t) => [0, 0, GREEN, 0, mix(.4, .95, t), tone]);
}

/* Paper: a pleated cone, low in front and tall behind, plus a skirt under the bow */
function paper() {
  for (const layer of [0, 1]) {
    const crease = smoothCurve(128, 9);
    surface(260, 44, (u, s) => {
      const a = u * PI, side = abs(u), k = min(1, side / .62), rise = k * k * (3 - 2 * k);
      const point = abs(((u * (layer ? 3.5 : 2.5) + .5 + 9) % 1) * 2 - 1);
      const q = max(0, s) * (.36 + .46 * rise + .10 * point * rise - .05 * layer);
      const fold = sin(a * 9 + 1.4 * layer) + .5 * sin(a * 17 + 2) + .5 * crease(u * .5 + .5);
      const lip = max(0, s - .8) * 5 * (1 - rise);
      const r = .40 + 3.2 * pow(q + 1e-4, .76) + .09 * layer * min(1, q * 4) + .16 * lip * lip + .045 * fold * min(1, q * 5);
      return [r * sin(a), BIND[1] + 4.5 * q - .10 * lip * lip, r * cos(a)];
    }, (u, s) => [0, 0, PAPER, 0, mix(.55, 1, min(1, s * 2.2)), layer]);
  }
  surface(200, 24, (u, s) => {
    const a = u * PI, fold = sin(a * 7) + .5 * sin(a * 12 + 1), r = (.38 + .66 * sin(PI / 2 * pow(max(s, 1e-4), .8))) * (1 + .10 * fold * (1 - .4 * s));
    return [r * sin(a), BIND[1] - 1.5 * s + .06 * fold * s, r * cos(a)];
  }, (u, s) => [0, 0, PAPER, 0, mix(.6, 1, s), 0]);
}

/* Filler sprays: thin stems with little round blossoms */
function spray(k, n) {
  const az = k * GOLDEN + .8, rad = 2.0 * sqrt((k + .5) / n), out = [cos(az), 0, sin(az)];
  if (out[2] * rad > .1 || heads.some(h => hypot(h[0] - out[0] * rad, h[2] - out[2] * rad) < .60)) return;
  const top = [out[0] * rad, -.26 * rad * rad + mix(.95, 1.75, rnd()) - (out[2] > .3 ? .35 : 0), out[2] * rad], mid = [top[0] * .62, mix(BIND[1], top[1], .48), top[2] * .62];
  const path = t => [0, 1, 2].map(i => (1 - t) ** 2 * top[i] + 2 * t * (1 - t) * mid[i] + t * t * BIND[i]);
  tube(path, () => .016, 5, 24, t => [0, 0, GREEN, 0, 1 - .6 * t, .9]);
  const pale = rnd() < .7 ? 0 : 1;
  for (let j = 0; j < 9; j++) {
    const root = path(rnd() * .16), d = V.norm([gauss(), gauss() + .9, gauss()]), end = V.add(root, d, mix(.10, .36, rnd())), r = mix(.045, .075, rnd());
    tube(t => V.add(root, V.add(end, root, -1), t), () => .009, 4, 2, () => [0, 0, GREEN, 0, .9, .9]);
    surface(8, 6, (u, v) => V.add(end, [r * sin(PI * v) * cos(-u * PI), -r * cos(PI * v), r * sin(PI * v) * sin(-u * PI)]), () => [0, 0, BLOSSOM, 0, 1, pale]);
  }
}

/* Loose petals: the shader moves them, uv and text slots carry where each one starts */
function fallingPetal(k) {
  const az = rnd() * 2 * PI, far = mix(2.9, 4.4, rnd()), size = mix(.2, .34, rnd()), start = k * .618 % 1, spin = rnd();
  const base = count, tone = rnd();
  surface(6, 8, (u, v) => [size * .42 * pow(sin(PI * (.1 + .82 * v)), .7) * u, size * (.16 * u * u + .25 * (v - .5) ** 2), size * (v - .5)],
    () => [start, spin, FALLING, 0, 1, tone]);
  for (let i = base; i < count; i++) { verts[i * FLOATS + 6] = far * cos(az); verts[i * FLOATS + 7] = far * sin(az); }
}

/* The knot. The ribbon itself is the simulated cloth below. */
function knot() {
  surface(28, 18, (u, v) => { const a = -u * PI, m = pow(sin(PI * v), .45), f = 1 + .07 * sin(5 * a + 2 * v);
    return V.add(BIND, [.155 * m * cos(a) * f, .20 * cos(PI * v), .99 + .10 * m * sin(a) * f]); }, () => [0, 0, SILK, 0, 1, .5]);
}

/* ---------- Cloth ribbon ----------
   One ribbon, two halves, starting behind the neck. Its shape is a heading that turns with
   arc length s, summed up point by point, so its length never changes while it is being tied:
     wrap  heading turns by s / r            a circle round the paper
     loop  phi(q) = c (-d + (pi + 2d) S(q))  c: 0 -> 1 curls a straight end into a closed teardrop
     tail  falls towards gravity
   That moving shape pulls on a cloth (Verlet steps + distance constraints), which adds
   the swing, the lag and the flutter. */
const step = (a, b, x) => { x = max(0, min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const RN = 100, RM = 7, WRAP = 2.02, LOOP = 3.25, TAIL = 1.75, NECK = .70, TILT = .95;
const TURN = q => step(.20, .80, q);
const DIP = (() => {                             // the d that closes the teardrop, by bisection
  let a = .1, b = 1.4;
  for (let n = 0; n < 40; n++) { const d = (a + b) / 2; let y = 0;
    for (let i = 0; i < 200; i++) y += sin(-d + (PI + 2 * d) * TURN((i + .5) / 200)); y > 0 ? a = d : b = d; }
  return a; })();

function ribbonShape(sg, t, clock, out) {
  const seen = step(2.7, 4.0, t), wrap = step(3.7, 5.0, t), curl = step(5.0, 7.0, t), fall = step(5.8, 7.3, t), pull = step(6.8, 7.5, t);
  const total = WRAP + LOOP + TAIL, ds = total / (RN - 1), o = -sg, p = [0, 0, -NECK];
  let a = 0, last = [o, 0, 0];
  for (let i = 0; i < RN; i++) {
    const s = i * ds; let d, w, half = .17;
    if (s < WRAP) {
      a += ds * mix(.40, PI / WRAP, wrap); d = [sg * cos(a), 0, sin(a)]; w = [0, 1, 0];
      if (s > WRAP * .7) d[2] += .39 / (WRAP * .3) * wrap; // climb over to the front of the knot
      half = mix(.17, mix(.17, .10, step(WRAP * .8, WRAP, s)), curl);
    } else if (s < WRAP + LOOP) {
      const q = (s - WRAP) / LOOP, f = curl * (-DIP + (PI + 2 * DIP) * TURN(q)), droop = (1 - curl) * min(1, q * 1.6) * .9;
      a += ds * mix(.40, 0, wrap);
      const h = [sg * cos(a), 0, sin(a)], c = [o * cos(f), sin(f) * sin(TILT) - droop, sin(f) * cos(TILT) + droop * .3];
      d = V.norm([0, 1, 2].map(n => mix(h[n], c[n], wrap)));
      w = V.norm([0, mix(1, cos(TILT), curl), -sin(TILT) * curl]);
      half = mix(.17, .075 + .20 * pow(sin(PI * q), .8), curl); last = d;
    } else {
      const q = (s - WRAP - LOOP) / TAIL, k = fall * step(-.05, .16, q), wave = .22 * sin(5.5 * q + sg);
      a += ds * mix(.40, 0, wrap);
      const h = wrap < 1 ? V.norm([0, 1, 2].map(n => mix([sg * cos(a), 0, sin(a)][n], last[n], wrap))) : last;
      d = V.norm([0, 1, 2].map(n => mix(h[n], [o * .42 + wave, -.9, .16][n], k)));
      w = V.norm([k * -o, 1 - k * .75, 0]); half = mix(.17, .08 + .12 * step(0, .5, q), curl);
    }
    const dot = V.dot(w, d); w = V.norm(V.add(w, d, -dot));
    for (let n = 0; n < 3; n++) p[n] += d[n] * ds * seen;
    const free = min(1, s / 1.4), loose = 1 - pull, tail = max(0, s - WRAP - LOOP) / TAIL;
    const ripple = .16 * seen * free * loose * sin(2.6 * s - 6 * t) , idle = .035 * tail * tail;
    const x = p[0] + idle * 1.4 * sin(clock * 1.3 + 3 * tail + sg), y = p[1] + ripple * (1 - .7 * curl), z = p[2] + .02 * sg * wrap + idle * sin(clock * 1.7 + 4 * tail);
    const roll = .55 * free * loose * sin(1.9 * s - 4 * t + sg);
    for (let j = 0; j < RM; j++) {
      const v = (j / (RM - 1) * 2 - 1) * half * min(1, seen * 3), cup = .035 * (1 - (j / (RM - 1) * 2 - 1) ** 2) * sin(7 * s + sg), b = (i * RM + j) * 3;
      const side = V.cross(w, d);
      for (let n = 0; n < 3; n++) out[b + n] = [x, y, z][n] + BIND[n] + w[n] * v * cos(roll) + side[n] * (v * sin(roll) + cup);
    }
  }
}
class Ribbon {
  constructor() {
    const n = RN * RM * 3;
    this.halves = [-1, 1].map(sg => ({sg, x: new Float64Array(n), old: new Float64Array(n), to: new Float64Array(n)}));
    this.mesh = new Float32Array(RN * RM * 2 * 6); this.index = [];
    for (let h = 0; h < 2; h++) for (let i = 0; i < RN - 1; i++) for (let j = 0; j < RM - 1; j++) {
      const a = h * RN * RM + i * RM + j, b = a + RM; this.index.push(a, b, a + 1, a + 1, b, b + 1); }
    this.reset(0);
  }
  reset(t) { for (const h of this.halves) { ribbonShape(h.sg, t, 0, h.x); h.old.set(h.x); } this.t = t; this.build(); }
  tick(t, clock) {
    const hold = mix(.10, .16, step(5, 7.4, t));
    for (const {sg, x, old, to} of this.halves) {
      ribbonShape(sg, t, clock, to);
      for (let i = 0; i < x.length; i++) { const was = x[i]; x[i] += (x[i] - old[i]) * .80 + hold * (to[i] - x[i]); old[i] = was; }
      const link = (a, b) => {                   // keep neighbours at their woven distance
        const X = x[b] - x[a], Y = x[b + 1] - x[a + 1], Z = x[b + 2] - x[a + 2], rest = hypot(to[b] - to[a], to[b + 1] - to[a + 1], to[b + 2] - to[a + 2]);
        const len = hypot(X, Y, Z) || 1e-6, g = (len - rest) / len * .5;
        x[a] += X * g; x[a + 1] += Y * g; x[a + 2] += Z * g; x[b] -= X * g; x[b + 1] -= Y * g; x[b + 2] -= Z * g; };
      for (let n = 0; n < 3; n++) {
        for (let i = 0; i < RN; i++) for (let j = 0; j < RM; j++) { const a = (i * RM + j) * 3; if (j < RM - 1) link(a, a + 3); if (i < RN - 1) link(a, a + RM * 3); }
        for (let i = 0; i < RM * 3; i++) x[i] = to[i];                    // held behind the neck
      }
    }
    this.t = t;
  }
  build() {
    this.halves.forEach(({x}, h) => { for (let i = 0; i < RN; i++) for (let j = 0; j < RM; j++) {
      const at = (a, b) => (max(0, min(RN - 1, a)) * RM + max(0, min(RM - 1, b))) * 3, a = at(i + 1, j), b = at(i - 1, j), c = at(i, j + 1), d = at(i, j - 1), k = at(i, j);
      const n = V.norm(V.cross([x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]], [x[c] - x[d], x[c + 1] - x[d + 1], x[c + 2] - x[d + 2]]));
      this.mesh.set([x[k], x[k + 1], x[k + 2], ...n], (h * RN * RM + i * RM + j) * 6); } });
  }
}

/* ---------- 4. Drawing ---------- */
const VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec3 pos; layout(location=1) in vec3 nor; layout(location=2) in vec4 uvt; layout(location=3) in vec4 inf; layout(location=4) in vec4 born;
uniform mat4 view, light; uniform float time, grown;
out vec3 P, N, L; out vec4 T; flat out float kind, ring; out float shade, tone;
void main(){
  /* Intro: everything grows out of the knot, buds open, paper folds round, the bow springs out */
  const vec3 knot = vec3(0., -3.15, 0.);
  vec3 p = pos, nn = nor;
  if (inf.x < 1.5 || (inf.x > 3.5 && inf.x < 4.5)) {
    float up = 1. - pow(1. - clamp((grown - born.w) / 1.7, 0., 1.), 3.), open = smoothstep(0., 1., (grown - 1.5 - born.w * 1.5) / 2.1);
    p = knot + (mix(born.xyz, pos, open) - knot) * up;
  } else if (inf.x > 2.5 && inf.x < 3.5) {
    float w = smoothstep(0., 1., (grown - 1.7) / 2.1), a = atan(p.x, p.z), b = (a < 0. ? -1. : 1.) * (3.14159 - (3.14159 - abs(a)) * w), t = b - a;
    p = vec3(sin(b) * length(pos.xz) * mix(.7, 1., w), knot.y + (p.y - knot.y) * w, cos(b) * length(pos.xz) * mix(.7, 1., w));
    nn = vec3(nn.x * cos(t) + nn.z * sin(t), nn.y, nn.z * cos(t) - nn.x * sin(t));
  } else if (inf.x < 2.5) {                       // the knot tightens; the cloth (ring 1) is already in place
    if (inf.y < .5) { vec3 c = vec3(0., -3.15, .99); float x = clamp((grown - 6.6) / .8, 0., 1.) - 1.; p = c + (p - c) * (1. + 2.7 * x * x * x + 1.7 * x * x); }
  } else p *= smoothstep(7.2, 8.8, grown);
  float s = pow(clamp((p.y + 3.) / 3., 0., 1.6), 2.);
  vec4 uvw = uvt;
  if (inf.x > 4.5) {                             // Rodrigues rotation while drifting down
    float f = fract(uvt.z + time * .035), a = uvt.w * 6.28 + time * (.6 + uvt.w);
    vec3 k = normalize(vec3(sin(uvt.w * 40.), .6, cos(uvt.w * 57.)));
    p = p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1. - cos(a));
    nn = nn * cos(a) + cross(k, nn) * sin(a) + k * dot(k, nn) * (1. - cos(a));
    p += vec3(uvt.x + .3 * sin(time * .5 + a), 3.6 - 9.6 * f, uvt.y); s = 0.; uvw = vec4(0., .7, 0., 0.);
  }
  p.xz += (inf.x > 2.5 && inf.x < 3.5 ? 0. : s) * .035 * vec2(sin(time * .8 + pos.x * .5), cos(time * .63 + pos.z * .5));
  P = p; N = nn; T = uvw; kind = inf.x; ring = inf.y; shade = inf.z; tone = inf.w;
  vec4 l = light * vec4(p, 1.); L = l.xyz * .5 + .5;
  gl_Position = view * vec4(p, 1.);
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 P, N, L; in vec4 T; flat in float kind, ring; in float shade, tone;
uniform vec3 eye, sun, rim; uniform sampler2D grain; uniform sampler2DShadow shadow;
out vec4 color;
void main(){
  vec3 E = normalize(eye - P), n = normalize(N);
  float side = dot(n, E) < 0. ? -1. : 1.;       // -1 is the outside of a petal
  vec4 g = texture(grain, kind < .5 ? vec2(T.x * .22 + tone * 7., T.y * .5 + tone * 3.) : vec2(T.x * .3 + tone, T.y * .4)) * 2. - 1.;
  vec3 base; float gloss, thin;
  if (kind < .5) {                                // deep stripe, blush, near-white edge, freckles, green throat
    float x = abs(T.x), v = T.y;
    base = mix(vec3(.66, .045, .130), vec3(.74, .20, .27), smoothstep(.04, .48, x + .25 * v * v));
    base = mix(base, vec3(.86, .60, .60), smoothstep(.50, .95, x + .22 * smoothstep(.75, 1., v)));
    vec2 q = vec2(T.x * 4.5, v * 17.), id = floor(q); float h = fract(sin(dot(id, vec2(41.3, 289.1)) + ring * 7.) * 4375.85);
    float dotted = smoothstep(.36, .20, length(fract(q) - .5 - .22 * vec2(h - .5, fract(h * 9.) - .5))) * step(.45, h);
    base = mix(base, vec3(.28, .005, .035), .85 * dotted * smoothstep(.10, .18, v) * smoothstep(.66, .45, v) * smoothstep(.85, .6, x));
    base = mix(base, vec3(.42, .50, .14), smoothstep(.17, .03, v));
    base *= (1. + .07 * g.r) * mix(.93, 1.05, tone); gloss = .14; thin = .35;
  } else if (kind < 1.5) {
    base = mix(vec3(.030, .085, .030), vec3(.075, .165, .050), tone * .6 + .25 * g.g + .1);
    base *= 1. + .18 * sin(T.x * 34. + g.r); gloss = .22; thin = .3;
  } else if (kind < 2.5) { base = vec3(.62, .012, .035); gloss = .8; thin = .2; }
  else if (kind < 3.5) { base = mix(vec3(.50, .33, .21), vec3(.60, .42, .29), tone); gloss = .04; thin = .25; }
  else if (kind < 4.5) { 
    base = ring < .5 ? mix(vec3(.80, .74, .60), vec3(.75, .30, .34), tone) : ring < 1.5 ? vec3(.42, .085, .015) : ring < 2.5 ? vec3(.55, .62, .30)
         : mix(vec3(.22, .34, .09), vec3(.78, .30, .34), smoothstep(.05, .6, tone)); gloss = .1; thin = .3; }
  else { base = mix(vec3(.60, .13, .17), vec3(.70, .26, .28), tone); gloss = .1; thin = .5; }

  n *= side;
  n = normalize(n + .05 * vec3(g.r, g.g, g.b) * (kind < 1.5 ? 1. : .2));
  float lit = 0.; vec2 px = 1.4 / vec2(textureSize(shadow, 0));
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
    lit += texture(shadow, vec3(L.xy + px * vec2(i, j), L.z - .0022));
  lit /= 9.;
  float d = dot(n, sun), diff = max(0., (d + .25) / 1.25);
  float back = max(0., dot(-n, sun)) * thin;     // light passing through the petal
  vec3 h = normalize(sun + E); float ndv = max(dot(n, E), 0.);
  float spec = pow(max(dot(n, h), 0.), 38.) * gloss, fres = pow(1. - ndv, 4.);
  if (kind < .5) base *= mix(.60, 1., smoothstep(.0, .30, ndv));     // dark outline keeps petals apart
  float sky = .5 + .5 * n.y;
  vec3 c = base * (vec3(1., .93, .85) * 2.2 * diff * mix(.10, 1., lit)
         + vec3(1., .45, .3) * back * mix(.25, 1., lit)
         + mix(vec3(.10, .07, .09), vec3(.30, .30, .36), sky) + .30 * ndv * ndv) * shade;
  c += vec3(1., .9, .85) * spec * lit * shade;
  c += (base * .8 + .05) * fres * max(0., dot(n, rim) + .35) * 1.5 * shade;
  c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14);
  color = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1.);         // alpha 1 = something is here
}`;
/* One pixel per cell: the average colour under it, darkened at depth edges and in creases */
const CELL = `#version 300 es
precision highp float;
uniform sampler2D scene, deep; uniform vec2 grid, lens;
out vec4 color;
float dist(vec2 id){ return lens.y * 2. / (lens.x + 1. - 2. * textureLod(deep, (id + .5) / grid, 0.).r); }
void main(){
  vec2 g = floor(gl_FragCoord.xy); ivec2 c = ivec2(int(g.x), int(g.y) * 2);
  vec4 a = .5 * (texelFetch(scene, c, 2) + texelFetch(scene, c + ivec2(0, 1), 2));
  if (a.a < .4) { color = vec4(0.); return; }
  float here = dist(g), front = here, around = 0.;
  for (int i = 0; i < 4; i++) { vec2 o = i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1); front = min(front, dist(g + o)); }
  for (int i = 0; i < 12; i++) { float q = float(i) * 2.4; around += clamp(here - dist(g + vec2(cos(q) * 1.5, sin(q)) * (1.5 + .45 * float(i))), 0., .8); }
  color = vec4(a.rgb / a.a * (1. - .50 * smoothstep(.05, .30, here - front)) * (1. - .70 * smoothstep(.05, .6, around / 12.)), 1.);
}`;
/* Running text over the cells; a line of text is two cells tall, so letters are large and shapes stay fine */
const TEXT = `#version 300 es
precision highp float;
uniform sampler2D cells, words; uniform vec2 cell, grid; uniform float time, high, sweep;
out vec4 color;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec2 px = vec2(gl_FragCoord.x, high - gl_FragCoord.y), id = floor(px / cell);
  vec4 k = texelFetch(cells, ivec2(int(id.x), int(grid.y - 1. - id.y)), 0);
  float tall = cell.y * 2., line = floor(px.y / tall), row = mod(line * 7., ${ROWS}.), scale = tall / ${ROW_H}.;
  vec2 uv = vec2((px.x / scale + line * 613.) / ${ROW_W}., (row + fract(px.y / tall)) / ${ROWS}.);
  float word = textureGrad(words, uv, vec2(1. / scale / ${ROW_W}., 0.), vec2(0., 1. / scale / ${ROWS * ROW_H}.)).r;
  vec3 o = vec3(0.);
  if (k.a > .5) {
    float d = (px.x + px.y * .6) / (cell.x * grid.x) - sweep;      // one pass of light when the bow is done
    o = k.rgb * (.54 + .84 * word) * (1. + .5 * exp(-d * d * 90.)) + word * .03;
  }
  else {
    vec2 star = floor(px / (cell.y * 2.5)), f = fract(px / (cell.y * 2.5)) - .5;
    float h = hash(star), tw = .5 + .5 * sin(time * (.4 + h * 40. - floor(h * 40.)) + h * 900.);
    if (h > .986) o = vec3(1., .72, .42) * tw * .55 * max(step(abs(f.x), .05) * step(abs(f.y), .2), step(abs(f.y), .05) * step(abs(f.x), .2));
  }
  color = vec4(o, 1.);
}`;
/* Light: glowing dust drawn over the text. Each particle is a formula of its seed and the intro clock. */
const SPARK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 seed; layout(location=1) in float kind;
uniform mat4 view; uniform float grown, time, size; uniform vec3 hearts[${FLOWERS}]; uniform sampler2D deep;
out vec4 tint; flat out float star;
void main(){
  vec3 p; float life = 0., big = 1.; vec4 s = seed; const vec3 knot = vec3(0., -3.15, 0.);
  vec3 dir = normalize(vec3(sin(s.x * 6.283) * sqrt(1. - pow(s.y * 2. - 1., 2.)), s.y * 2. - 1., cos(s.x * 6.283) * sqrt(1. - pow(s.y * 2. - 1., 2.))));
  if (kind < .5) {                               // fireflies that never leave
    float a = s.x * 6.283 + time * (.05 + .08 * s.y), r = 1.6 + 2.6 * s.z;
    p = vec3(r * cos(a), -4.4 + 7.2 * s.w + .35 * sin(time * .5 + s.y * 40.), r * sin(a));
    life = pow(.5 + .5 * sin(time * (.7 + s.y) + s.z * 50.), 3.) * smoothstep(7.2, 9.5, grown);
  } else if (kind < 1.5) {                       // a double helix that lifts the stems
    float age = (grown - s.x * 3.) / (1.8 + 1.4 * s.y), arm = step(.5, s.z) * 3.1416;
    float y = age * age * .25 + age * .75, a = arm + y * 7.5 + s.x * 3. + (s.w - .5) * .7;
    float r = .35 + 2.3 * pow(y, .8) + (fract(s.z * 7.) - .5) * .35;
    p = vec3(r * cos(a), -4.7 + 6.6 * y + (s.w - .5) * .4, r * sin(a));
    life = step(0., age) * smoothstep(0., .12, age) * smoothstep(1., .55, age);
  } else if (kind < 2.5) {                       // pollen thrown out as each lily opens
    int k = int(s.w * ${FLOWERS}.); float age = grown - (2.1 + float(k) * .165) - s.z * .5, out_ = 1. - exp(-2.2 * max(age, 0.));
    p = hearts[k] + dir * out_ * (.5 + 1.5 * fract(s.z * 13.)) + vec3(.08 * sin(age * 4. + s.x * 20.), .35 * out_ - .16 * age * age, .08 * cos(age * 3. + s.y * 20.));
    life = step(0., age) * smoothstep(2.6, .5, age);
  } else if (kind < 3.5) {                       // glitter that travels with the ribbon round the neck
    float t = 2.8 + s.x * 4.2, age = grown - t, a = s.y * 6.283 + t * 2.5, r = mix(2.5, .8, smoothstep(3.7, 5., t));
    p = knot + vec3(r * cos(a), (s.z - .5) * .5 - .22 * age * age, r * sin(a)) + dir * .35 * age;
    life = step(0., age) * smoothstep(1.5, .1, age);
  } else {                                       // the burst when the bow is pulled tight
    float age = grown - 7.05 - s.z * .15, out_ = 1. - exp(-2.6 * max(age, 0.)); vec3 d = normalize(dir + vec3(0., .25, .5));
    p = knot + vec3(0., 0., 1.) + d * out_ * (.5 + 3.4 * s.w) - vec3(0., .20 * age * age, 0.);
    life = step(0., age) * smoothstep(2.8, .3, age) * mix(.12, 1., smoothstep(0., .45, age)); big = 1.25;
  }
  gl_Position = view * vec4(p, 1.);
  vec3 q = gl_Position.xyz / gl_Position.w * .5 + .5;
  if (q.z > textureLod(deep, q.xy, 0.).r + .0008) life *= .0;      // hidden behind the flowers
  float pick = fract(s.x * 17. + s.y * 31.), twinkle = .65 + .35 * sin(time * 9. + s.z * 90.);
  star = step(.86, fract(s.z * 23.));
  vec3 c = pick < .45 ? vec3(1., .72, .36) : pick < .8 ? vec3(1., .46, .58) : vec3(1., .92, .84);
  tint = vec4(c * life * twinkle, 1.);
  gl_PointSize = size * big * (.5 + .9 * fract(s.w * 11.)) * (1. + 1.6 * star) * (.5 + .5 * life) / gl_Position.w;
  if (life < .01) gl_Position = vec4(2., 2., 2., 1.);
}`;
const SPARK_FS = `#version 300 es
precision highp float; in vec4 tint; flat in float star; out vec4 color;
void main(){
  vec2 p = gl_PointCoord * 2. - 1.; float d = length(p), fall = max(0., 1. - d);
  float g = .85 * exp(-d * d * 28.) + .30 * fall * fall * fall;
  if (star > .5) g += .7 * fall * (exp(-abs(p.x) * 26.) + exp(-abs(p.y) * 26.)) * fall;
  color = vec4(tint.rgb * g, 0.);
}`;
const QUAD = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.), 0., 1.); }`;
const DEPTH = `#version 300 es
precision highp float; void main(){}`;

const mul = (a, b) => { const o = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
const look = (e, c) => { const z = V.norm(V.add(e, c, -1)), x = V.norm(V.cross([0, 1, 0], z)), y = V.cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]; };

function start() {
  const canvas = document.getElementById('c'), msg = document.getElementById('msg');
  const gl = canvas.getContext('webgl2', {antialias: false, alpha: false, powerPreference: 'high-performance'});
  if (!gl) { msg.textContent = 'This bouquet needs WebGL 2. Please open it in an up-to-date browser.'; return; }

  for (let k = 0; k < FLOWERS; k++) { delay = k * .11; flower(k); }
  for (let k = 0; k < 13; k++) { delay = .2 + k * .04; leaf(k, 13); }
  for (let k = 0; k < 90; k++) { delay = 1 + k * .012; spray(k, 90); }
  for (let k = 0; k < 4; k++) { delay = .7 + k * .15; bud(k); }
  delay = 0;
  paper(); knot();
  for (let k = 0; k < 34; k++) fallingPetal(k);

  const program = (vs, fs) => { const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t);
      gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const at = {}; return {p, u: n => n in at ? at[n] : at[n] = gl.getUniformLocation(p, n)}; };
  const main = program(VS, FS), dark = program(VS, DEPTH), shade = program(QUAD, CELL), type = program(QUAD, TEXT), spark = program(SPARK_VS, SPARK_FS);

  const solid = gl.createVertexArray(); gl.bindVertexArray(solid);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  [[3, 0], [3, 12], [4, 24], [4, 40], [4, 56]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, FLOATS * 4, o); });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
  const total = index.length; verts.length = index.length = 0;

  const ribbon = new Ribbon(), silk = gl.createVertexArray(), silkBuffer = gl.createBuffer();
  gl.bindVertexArray(silk); gl.bindBuffer(gl.ARRAY_BUFFER, silkBuffer); gl.bufferData(gl.ARRAY_BUFFER, ribbon.mesh, gl.DYNAMIC_DRAW);
  for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12); }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ribbon.index), gl.STATIC_DRAW);
  gl.vertexAttrib4f(2, 0, 0, 0, 0); gl.vertexAttrib4f(3, SILK, 1, 1, .5); gl.vertexAttrib4f(4, 0, 0, 0, 0);
  const drawAll = () => { gl.bindVertexArray(solid); gl.drawElements(gl.TRIANGLES, total, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(silk); gl.drawElements(gl.TRIANGLES, ribbon.index.length, gl.UNSIGNED_SHORT, 0); };

  const COUNTS = [160, 1800, 1700, 800, 900], dust = [], sparks = gl.createVertexArray();
  COUNTS.forEach((c, kind) => { for (let i = 0; i < c; i++) dust.push(rnd(), rnd(), rnd(), rnd(), kind); });
  gl.bindVertexArray(sparks); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dust), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);

  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const smooth = t => { gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (aniso) gl.texParameterf(t, aniso.TEXTURE_MAX_ANISOTROPY_EXT, min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); };

  // Petal grain: three FFT-filtered noise fields
  const G = 256, fields = [smoothField(G, 34, 2.5), smoothField(G, 9, 5), smoothField(G, 20, 6)], rgba = new Uint8Array(G * G * 4);
  for (let i = 0; i < G * G; i++) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = max(0, min(255, 128 + fields[c][i] * 50));
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, G, G, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba); gl.generateMipmap(gl.TEXTURE_2D); smooth(gl.TEXTURE_2D);

  // Shadow map
  const M = 1536, shadow = gl.createTexture(), fb = gl.createFramebuffer(), D = gl.TEXTURE_2D;
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(D, shadow); gl.texStorage2D(D, 1, gl.DEPTH_COMPONENT24, M, M);
  gl.texParameteri(D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, D, shadow, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);

  // Running text
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(D, gl.createTexture());
  gl.texImage2D(D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, runningText()); gl.generateMipmap(D); smooth(D);

  // Off-screen picture: 4 x 8 samples per cell, so mip level 2 is the cell average
  const multi = gl.createFramebuffer(), flat = gl.createFramebuffer(), rbc = gl.createRenderbuffer(), rbd = gl.createRenderbuffer(), small = gl.createFramebuffer();
  let picture = null, depth = null, cells = null, low = 0, cw = 0, ch = 0, cols = 0, rows = 0;
  function resize(w, h, dpr) {
    canvas.width = w; canvas.height = h;
    // Text lines: about 15 px on a desktop, 7 px on a phone
    ch = Math.round(max(3.5, min(9, min(innerWidth * 1.35, innerHeight) / 135)) * dpr); cw = Math.round(ch * .62);
    cols = Math.ceil(w / cw); rows = Math.ceil(h / ch);
    const W = cols * 4, HH = rows * 8, n = min(low ? 0 : 4, gl.getParameter(gl.MAX_SAMPLES));
    gl.deleteTexture(picture); picture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(D, picture); gl.texStorage2D(D, 3, gl.RGBA8, W, HH);
    gl.texParameteri(D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST); gl.texParameteri(D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, flat); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, D, picture, 0);
    gl.deleteTexture(cells); cells = gl.createTexture();
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(D, cells); gl.texStorage2D(D, 1, gl.RGBA8, cols, rows);
    gl.texParameteri(D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, small); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, D, cells, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, flat);
    gl.deleteTexture(depth); depth = gl.createTexture();
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(D, depth); gl.texStorage2D(D, 1, gl.DEPTH_COMPONENT24, W, HH);
    gl.texParameteri(D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, D, depth, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, multi);
    for (const [rb, f, at] of [[rbc, gl.RGBA8, gl.COLOR_ATTACHMENT0], [rbd, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, W, HH);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, rb); }
  }

  gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);

  /* Camera */
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const q = new URLSearchParams(location.search);     // ?yaw=1.2&still freezes a view
  let yaw = +(q.get('yaw') || 0), pitch = +(q.get('pitch') || .26), zoom = +(q.get('zoom') || 1), swing = 0, last = 0;
  const frozen = still || q.has('still');
  let grown = q.has('t') ? +q.get('t') : frozen ? 99 : 0, slow = 0, frames = 0;   // ?t=2 freezes the intro at 2 s
  const replay = () => { if (!q.has('t')) { grown = 0; ribbon.reset(0); } };
  let owed = 0;
  if (frozen && !q.has('t')) { ribbon.reset(99); for (let i = 0; i < 200; i++) ribbon.tick(99, 0); }
  else if (q.has('t')) for (let t = 0; t < grown; t += 1 / 60) ribbon.tick(t, t);
  ribbon.build();
  canvas.ondblclick = replay;
  const fingers = new Map(); let gap = 0;
  const clampView = () => { pitch = max(-.35, min(1.35, pitch)); zoom = max(.6, min(3.2, zoom)); };
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; };
  canvas.onpointermove = e => { const f = fingers.get(e.pointerId); if (!f) return;
    if (fingers.size == 1) { yaw += (e.clientX - f[0]) * .006; pitch += (e.clientY - f[1]) * .005; }
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size == 2) { const [a, b] = [...fingers.values()], d = hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom *= d / gap; gap = d; }
    clampView(); };
  canvas.onpointerup = canvas.onpointercancel = e => { fingers.delete(e.pointerId); gap = 0; };
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom *= exp(-e.deltaY * .0012); clampView(); }, {passive: false});
  canvas.onkeydown = e => { const k = {ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .08], ArrowDown: [0, -.08]}[e.key];
    if (k) { yaw += k[0]; pitch += k[1]; } else if (e.key == '+' || e.key == '=') zoom *= 1.1; else if (e.key == '-') zoom /= 1.1; else if (e.key == 'r') replay(); else return;
    e.preventDefault(); clampView(); };

  function frame(ms) {
    const t = ms / 1000, dt = min(.05, t - last); last = t;
    if (!q.has('t')) grown += dt;
    // Slow graphics card: drop anti-aliasing first, then render fewer screen pixels
    if (frames++ > 20) { slow += min(.1, dt); if (frames > 80) { if (slow / 60 > 1 / 38 && low < 2) { low++; canvas.width = 0; } frames = 21; slow = 0; } }
    const arrive = pow(1 - min(1, grown / 4.4), 3);     // the camera swings in while the bouquet forms
    if (!frozen && !fingers.size && grown > 8.4) swing += dt;          // sways left and right so the wrap stays in front
    const turn = yaw + .55 * sin(swing * .28) - 1.1 * arrive;
    const dpr = min(devicePixelRatio || 1, low > 1 ? 1 : 2), w = max(1, innerWidth * dpr | 0), h = max(1, innerHeight * dpr | 0);
    if (canvas.width != w || canvas.height != h) resize(w, h, dpr);
    // The cloth runs in fixed 1/60 s steps, whatever the screen's refresh rate
    if (!q.has('t') && !frozen) for (owed = min(owed + dt, .1); owed > 0; owed -= 1 / 60) ribbon.tick(min(grown, 99), t);
    if (!frozen || frames < 4) { ribbon.build(); gl.bindVertexArray(silk); gl.bindBuffer(gl.ARRAY_BUFFER, silkBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbon.mesh); }
    const close = step(4.2, 5.3, grown) * (1 - step(7.7, 9.4, grown));     // lean in while the bow is tied
    const aspect = cols * cw / (rows * ch), fov = .5, focal = 1 / Math.tan(fov / 2);
    const dist = max(3.72, 3.35 / aspect) * focal / zoom * (1 - .18 * arrive) * (1 - .30 * close) + 1.2;
    const mid = [0, -.95 * close + mix(-1.32, -.1, min(1, max(0, (zoom - 1) / 1.2))), 0];
    const dir = (y, p) => [sin(y) * cos(p), sin(p), cos(y) * cos(p)];
    const eye = V.add(mid, dir(-turn, pitch), dist), sun = dir(-turn - .62, .80), rim = dir(-turn + 2.5, .5);
    const near = max(.3, dist - 5.5), far = dist + 6;
    const view = mul([focal / aspect, 0, 0, 0, 0, focal, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0], look(eye, mid));
    const B = 4.3, light = mul([1 / B, 0, 0, 0, 0, 1 / B, 0, 0, 0, 0, -1 / 6, 0, 0, 0, -10 / 6, 1], look(V.add([0, -1.5, 0], sun, 10), [0, -1.5, 0]));
    const clock = frozen ? 0 : t;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, M, M); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(dark.p); gl.uniformMatrix4fv(dark.u('view'), false, light); gl.uniform1f(dark.u('time'), clock); gl.uniform1f(dark.u('grown'), grown);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(D, null);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); drawAll(); gl.disable(gl.POLYGON_OFFSET_FILL);

    gl.bindFramebuffer(gl.FRAMEBUFFER, multi); gl.viewport(0, 0, cols * 4, rows * 8); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(D, shadow); gl.useProgram(main.p);
    gl.uniformMatrix4fv(main.u('view'), false, view); gl.uniformMatrix4fv(main.u('light'), false, light);
    gl.uniform3fv(main.u('eye'), eye); gl.uniform3fv(main.u('sun'), sun); gl.uniform3fv(main.u('rim'), rim); gl.uniform1f(main.u('time'), clock); gl.uniform1f(main.u('grown'), grown);
    gl.uniform1i(main.u('grain'), 1); gl.uniform1i(main.u('shadow'), 2);
    drawAll();

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, multi); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat);
    gl.blitFramebuffer(0, 0, cols * 4, rows * 8, 0, 0, cols * 4, rows * 8, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(D, picture); gl.generateMipmap(D);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, small); gl.viewport(0, 0, cols, rows); gl.useProgram(shade.p);
    gl.uniform1i(shade.u('scene'), 4); gl.uniform1i(shade.u('deep'), 5); gl.uniform2f(shade.u('grid'), cols, rows);
    gl.uniform2f(shade.u('lens'), (far + near) / (far - near), far * near / (far - near));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.useProgram(type.p);
    gl.uniform1i(type.u('cells'), 6); gl.uniform1i(type.u('words'), 3);
    gl.uniform2f(type.u('cell'), cw, ch); gl.uniform2f(type.u('grid'), cols, rows); gl.uniform1f(type.u('time'), clock); gl.uniform1f(type.u('high'), h);
    gl.uniform1f(type.u('sweep'), -.4 + 2.4 * max(0, min(1, (grown - 7.5) / 1.6)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(sparks); gl.useProgram(spark.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniformMatrix4fv(spark.u('view'), false, view); gl.uniform1f(spark.u('grown'), grown); gl.uniform1f(spark.u('time'), clock);
    gl.uniform1f(spark.u('size'), .15 * focal * h / 2); gl.uniform3fv(spark.u('hearts'), hearts); gl.uniform1i(spark.u('deep'), 5);
    gl.drawArrays(gl.POINTS, 0, grown < 11 ? dust.length / 5 : COUNTS[0]);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
    requestAnimationFrame(frame);
  }

  msg.remove(); canvas.classList.add('on'); requestAnimationFrame(frame);
  document.documentElement.dataset.ready = 1;
}
setTimeout(start, 30);
