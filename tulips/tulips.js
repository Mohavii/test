'use strict';
/* A bouquet from equations. No images, no 3D models, no fonts, no libraries.
   Everything is painted with tiny text that says "I love you" in every language.
   1. fft()      radix-2 Cooley-Tukey, used for every smoothing step below
   2. lettering  Fourier series -> outline -> 2D FFT Gaussian low-pass
   3. petals     r(v), z(v), W(v) surfaces with FFT-smoothed ruffles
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
const S = 512;
const pad = Object.assign(document.createElement('canvas'), {width: S, height: S});
const pen = pad.getContext('2d', {willReadFrequently: true});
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
function ink(phrase) {
  pen.fillStyle = '#000'; pen.fillRect(0, 0, S, S); pen.fillStyle = '#fff'; pen.beginPath();
  trace(pen, phrase[3], 512, S / 2, S / 2, phrase[2] * S);
  pen.fill('nonzero');
  const d = pen.getImageData(0, 0, S, S).data, out = new Float64Array(S * S);
  for (let i = 0; i < S * S; i++) out[i] = d[i * 4] / 255;
  return out;
}
/* Two phrases share one complex FFT, as real and imaginary parts. Channel R is the
   letter with a tight Gaussian low-pass, channel G is a wide one: the glow. */
function letterLayers(a, b) {
  const re = ink(a), im = b ? ink(b) : new Float64Array(S * S), out = [new Uint8Array(S * S * 2), new Uint8Array(S * S * 2)];
  fft2(re, im, S);
  [1.3, 11].forEach((sigma, ch) => {
    const r = re.slice(), m = im.slice(), q = 2 * (PI * sigma / S) ** 2;
    const g = Float64Array.from({length: S}, (_, i) => exp(-q * freq(i, S) ** 2));
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, h = g[x] * g[y]; r[i] *= h; m[i] *= h; }
    fft2(r, m, S, true);
    for (let i = 0; i < S * S; i++) { out[0][i * 2 + ch] = max(0, min(255, r[i] * 255)); out[1][i * 2 + ch] = max(0, min(255, m[i] * 255)); }
  });
  return out;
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
      const [x0, x1, y0, y1] = LETTERS[next % LETTERS.length][4], s = min(27, 29 / (y1 - y0)), w = (x1 - x0) * s;
      if (used + w + 14 > ROW_W) break;
      line.push([LETTERS[next % LETTERS.length], s, w]); used += w + 14; next++;
    }
    const gap = 14 + (ROW_W - used) / line.length; let x = gap / 2;
    for (const [p, s, w] of line) {
      const [x0, , y0, y1] = p[4];
      g.beginPath(); trace(g, p[5], 64, x - x0 * s, (row + .5) * ROW_H + (y0 + y1) / 2 * s, s); g.fill('nonzero');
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
const verts = [], index = [];                    // pos3 normal3 uv2 text2 kind layer shade tone
let count = 0;
/* Any surface f(u, v) with u in [-1, 1] and v in [0, 1]; normals from partial derivatives */
function surface(nu, nv, f, info) {
  const base = count, e = 1e-3;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu * 2 - 1, v = j / nv, p = f(u, v);
    const m = max(.004, min(.996, v)), v0 = m - e, v1 = m + e;   // stay off the poles
    const uu = V.add(f(u + e, m), f(u - e, m), -1), vv = V.add(f(u, v1), f(u, v0), -1);
    const q = info(u, v, p);
    verts.push(...p, ...V.norm(V.cross(uu, vv)), u, v, ...q);
    count++;
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = base + j * (nu + 1) + i, b = a + nu + 1; index.push(a, a + 1, b, b, a + 1, b + 1);
  }
}
const heads = [];                               // where the tulips sit, so fillers can avoid them
const PETAL = 0, GREEN = 1, SILK = 2, PAPER = 3, BLOSSOM = 4, FALLING = 5;
const FLOWERS = 15, GOLDEN = PI * (3 - sqrt(5));
const BIND = [0, -3.15, 0], H = 1.42;

function tube(path, radius, nu, nv, info) {
  surface(nu, nv, (u, t) => {
    const a = V.norm(V.add(path(min(1, t + .002)), path(max(0, t - .002)), -1));
    const n = V.norm(V.cross(a, [0, 0, 1])), b = V.cross(a, n), r = radius(t), w = -u * PI;
    return V.add(V.add(path(t), n, r * cos(w)), b, r * sin(w));
  }, (u, t) => info(t));
}

function tulip(k) {
  const rad = 1.84 * sqrt((k + .25) / FLOWERS), az = k * GOLDEN + PI / 2;   // Vogel's sunflower spiral
  const out = [cos(az), 0, sin(az)];
  const at = [out[0] * rad, -.30 * rad * rad - .16 * out[2] * rad + (rnd() - .5) * .16, out[2] * rad];
  heads.push(at);
  const Y = V.norm([out[0] * rad * .24, 1, out[2] * rad * .24]);
  const X = V.norm(V.add(out, Y, -V.dot(out, Y))), Z = V.cross(X, Y);
  const place = (x, y, z) => [0, 1, 2].map(i => at[i] + X[i] * x + Y[i] * y + Z[i] * z);
  const size = mix(1.0, 1.1, rnd()), close = mix(.24, .44, rnd()), tone = rnd();
  const turn = (rnd() - .5) * .3;

  for (let p = 0; p < 6; p++) {
    const inner = p > 2, th0 = turn + (p % 3) * 2 * PI / 3 + (inner ? PI / 3 : 0);
    const ruffle = smoothCurve(64, 4), wave = smoothCurve(64, 3), o = rnd() * .5;
    const A = (inner ? .52 : .575) * size, h = H * size * (inner ? 1.0 : .97) * mix(.97, 1.03, rnd());
    const flare = inner ? .0 : .07 * rnd();
    const R = v => A * (1 - pow(1 - v, 3.1)) * (1 - close * pow(v, 2.4)) + flare * pow(v, 7);
    const W = v => 1.3 * A * pow(v, .42) * pow(1 - v, .56) * 1.42;
    const Phi = v => { const r = R(v) + 1e-4; return 1.16 * tanh(W(v) / r / 1.16); };
    const f = (u, v) => {
      v = max(0, min(1, v));
      const th = th0 + u * Phi(v), rim = u * u * u * u * (1 - pow(v, 7));   // fades out at the tip
      const r = R(v) + .02 * u * v                                    // each petal tucks under the next
        - .022 * exp(-((u / .1) ** 2)) * sin(PI * v)                  // midrib
        + .03 * rim * ruffle(o + v * .5) * v + .012 * wave(u * .25 + v * .2 + .5) * v * (1 - pow(v, 7));
      const z = h * pow(v, 1.12) + .02 * rim * wave(o + v * .5) * v;
      return place(r * cos(th), z, r * sin(th));
    };
    const layer = inner ? -1 : (p * FLOWERS + k) % LETTERS.length;
    surface(30, 40, f, (u, v) => [.5 - u * Phi(v) * R(v) / (1.06 * size), .5 + (h * pow(v, 1.12) - .57 * h) / (1.06 * size),
      PETAL, layer, mix(.35, 1, min(1, v * 1.7)) * (inner ? .8 : 1), tone]);
  }

  /* Stem: a Bezier curve through the ribbon, swept by a circle */
  const tie = V.add(BIND, [out[0] * rad * .13, 0, out[2] * rad * .13]);
  const end = [-out[0] * rad * .25 + (rnd() - .5) * .2, -4.35 - rnd() * .22, -out[2] * rad * .3 + (rnd() - .5) * .2];
  const mid = V.add([at[0] * .66, at[1], at[2] * .66], Y, -1.4), wob = smoothCurve(64, 3);
  const path = t => {
    if (t < .7) { const s = t / .7, q = 1 - s;
      const c = V.add(tie, V.add(tie, end, -1), .5);
      return [0, 1, 2].map(i => q ** 3 * at[i] + 3 * q * q * s * mid[i] + 3 * q * s * s * c[i] + s ** 3 * tie[i] + (i == 1 ? 0 : .03 * wob(t + i * .3) * sin(PI * s)));
    }
    return V.add(tie, V.add(end, tie, -1), (t - .7) / .3);
  };
  tube(path, () => .052, 10, 44, t => [0, 0, GREEN, -1, t < .7 ? mix(.95, .4, t / .7) : .8, tone]);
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
  }, (u, t) => [0, 0, GREEN, -1, mix(.4, .95, t), tone]);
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
    }, (u, s) => [0, 0, PAPER, -1, mix(.55, 1, min(1, s * 2.2)), layer]);
  }
  surface(200, 24, (u, s) => {
    const a = u * PI, fold = sin(a * 7) + .5 * sin(a * 12 + 1), r = (.38 + .66 * sin(PI / 2 * pow(max(s, 1e-4), .8))) * (1 + .10 * fold * (1 - .4 * s));
    return [r * sin(a), BIND[1] - 1.5 * s + .06 * fold * s, r * cos(a)];
  }, (u, s) => [0, 0, PAPER, -1, mix(.6, 1, s), 0]);
}

/* Filler sprays: thin stems with little round blossoms */
function spray(k, n) {
  const az = k * GOLDEN + .8, rad = 2.0 * sqrt((k + .5) / n), out = [cos(az), 0, sin(az)];
  if (out[2] * rad > .1 || heads.some(h => hypot(h[0] - out[0] * rad, h[2] - out[2] * rad) < .52)) return;
  const top = [out[0] * rad, -.26 * rad * rad + mix(.95, 1.75, rnd()) - (out[2] > .3 ? .35 : 0), out[2] * rad], mid = [top[0] * .62, mix(BIND[1], top[1], .48), top[2] * .62];
  const path = t => [0, 1, 2].map(i => (1 - t) ** 2 * top[i] + 2 * t * (1 - t) * mid[i] + t * t * BIND[i]);
  tube(path, () => .016, 5, 24, t => [0, 0, GREEN, -1, 1 - .6 * t, .9]);
  const pale = rnd() < .7 ? 0 : 1;
  for (let j = 0; j < 9; j++) {
    const root = path(rnd() * .16), d = V.norm([gauss(), gauss() + .9, gauss()]), end = V.add(root, d, mix(.10, .36, rnd())), r = mix(.045, .075, rnd());
    tube(t => V.add(root, V.add(end, root, -1), t), () => .009, 4, 2, () => [0, 0, GREEN, -1, .9, .9]);
    surface(8, 6, (u, v) => V.add(end, [r * sin(PI * v) * cos(-u * PI), -r * cos(PI * v), r * sin(PI * v) * sin(-u * PI)]), () => [0, 0, BLOSSOM, -1, 1, pale]);
  }
}

/* Loose petals: the shader moves them, uv and text slots carry where each one starts */
function fallingPetal(k) {
  const az = rnd() * 2 * PI, far = mix(2.9, 4.4, rnd()), size = mix(.2, .34, rnd()), start = k * .618 % 1, spin = rnd();
  const base = count;
  surface(6, 8, (u, v) => [size * .42 * pow(sin(PI * (.1 + .82 * v)), .7) * u, size * (.16 * u * u + .25 * (v - .5) ** 2), size * (v - .5)],
    () => [start, spin, FALLING, -1, 1, rnd()]);
  for (let i = base; i < count; i++) { verts[i * 14 + 6] = far * cos(az); verts[i * 14 + 7] = far * sin(az); }
}

function ribbon() {
  const info = shade => () => [0, 0, SILK, -1, shade, .5], fold = smoothCurve(64, 7);
  surface(80, 12, (u, v) => { const a = -u * PI, y = v - .5, r = .60 + .05 * (2 * y) ** 2 + .008 * sin(9 * y + 3 * sin(a * 2));
    return V.add(BIND, [r * cos(a), y * .4, r * sin(a)]); }, info(.9));
  for (const s of [-1, 1]) {
    surface(10, 60, (u, t) => {                  // loops: x = sin(pi t), z = sin(2 pi t)
      const b = sin(PI * t);
      return V.add(BIND, [s * 1.35 * b, u * (.08 + .24 * b) + .42 * b * b - .05, .86 + .2 * sin(2 * PI * t) - .1 * b + .02 * fold(t + u * .05)]);
    }, info(1));
    surface(10, 60, (u, t) => V.add(BIND, [s * (.05 + .75 * t + .07 * sin(4 * t)) + u * (.08 + .1 * t), -1.7 * t - .1 * u * s * t, .86 + .3 * sin(PI * min(1, t * 1.2) / 2) + .09 * sin(5.5 * t + s) + .02 * u]), info(1));
  }
  surface(24, 16, (u, v) => V.add(BIND, [.17 * pow(sin(PI * v), .5) * cos(-u * PI), .20 * cos(PI * v), .92 + .11 * sin(PI * v) * sin(-u * PI)]), info(1));
}

/* ---------- 4. Drawing ---------- */
const VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec3 pos; layout(location=1) in vec3 nor; layout(location=2) in vec4 uvt; layout(location=3) in vec4 inf;
uniform mat4 view, light; uniform float time;
out vec3 P, N, L; out vec4 T; flat out float kind, layer; out float shade, tone;
void main(){
  vec3 p = pos; float s = pow(clamp((p.y + 3.) / 3., 0., 1.6), 2.);
  vec3 nn = nor; vec4 uvw = uvt;
  if (inf.x > 4.5) {                             // Rodrigues rotation while drifting down
    float f = fract(uvt.z + time * .035), a = uvt.w * 6.28 + time * (.6 + uvt.w);
    vec3 k = normalize(vec3(sin(uvt.w * 40.), .6, cos(uvt.w * 57.)));
    p = p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1. - cos(a));
    nn = nn * cos(a) + cross(k, nn) * sin(a) + k * dot(k, nn) * (1. - cos(a));
    p += vec3(uvt.x + .3 * sin(time * .5 + a), 3.6 - 9.6 * f, uvt.y); s = 0.; uvw = vec4(0., .7, 0., 0.);
  }
  p.xz += (inf.x > 2.5 && inf.x < 3.5 ? 0. : s) * .035 * vec2(sin(time * .8 + pos.x * .5), cos(time * .63 + pos.z * .5));
  P = p; N = nn; T = uvw; kind = inf.x; layer = inf.y; shade = inf.z; tone = inf.w;
  vec4 l = light * vec4(p, 1.); L = l.xyz * .5 + .5;
  gl_Position = view * vec4(p, 1.);
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DArray; precision highp sampler2DShadow;
in vec3 P, N, L; in vec4 T; flat in float kind, layer; in float shade, tone;
uniform vec3 eye, sun, rim; uniform sampler2DArray letters; uniform sampler2D grain; uniform sampler2DShadow shadow;
out vec4 color;
void main(){
  vec3 E = normalize(eye - P), n = normalize(N);
  float side = dot(n, E) < 0. ? -1. : 1.;       // -1 is the outside of a petal
  vec4 g = texture(grain, kind < .5 ? vec2(T.x * .22 + tone * 7., T.y * .5 + tone * 3.) : vec2(T.x * .3 + tone, T.y * .4)) * 2. - 1.;
  vec3 base; float gloss, thin; float ink = 0., glow = 0.;
  if (kind < .5) {
    float v = T.y, edge = abs(T.x);
    base = mix(vec3(.30, .001, .008), vec3(.56, .004, .014), smoothstep(.05, .9, v));
    base = mix(base, vec3(.95, .085, .07), .7 * smoothstep(.62, 1., max(edge, v * .97)));   // pale rim
    base = mix(base, vec3(.60, .42, .08), .75 * smoothstep(.13, .0, v));
    base *= (1. + .17 * g.r) * mix(.88, 1.08, tone) * (1. - .16 * exp(-T.x * T.x * 220.) * (1. - v));
    gloss = .30; thin = .55;
    if (side < 0. && layer > -.5) {
      vec2 t = texture(letters, vec3(T.z, 1. - T.w, layer)).rg;
      float in_ = step(0., min(min(T.z, 1. - T.z), min(T.w, 1. - T.w)));
      float w = max(fwidth(t.r), .02);
      float seen = smoothstep(.22, .38, abs(dot(n, E)));    // no slivers of words at the edges
      ink = smoothstep(.5 - w, .5 + w, t.r) * in_ * seen; glow = t.g * in_ * seen;
    }
  } else if (kind < 1.5) {
    base = mix(vec3(.030, .085, .030), vec3(.075, .165, .050), tone * .6 + .25 * g.g + .1);
    base *= 1. + .18 * sin(T.x * 34. + g.r); gloss = .22; thin = .3;
  } else if (kind < 2.5) { base = vec3(.62, .012, .035); gloss = .45; thin = .2; }
  else if (kind < 3.5) { base = mix(vec3(.50, .33, .21), vec3(.60, .42, .29), tone); gloss = .04; thin = .25; }
  else if (kind < 4.5) { base = mix(vec3(.80, .74, .60), vec3(.75, .30, .34), tone); gloss = .1; thin = .3; }
  else { base = mix(vec3(.50, .004, .014), vec3(.75, .03, .035), tone); gloss = .2; thin = .6; }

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
  if (kind < .5) base *= mix(.30, 1., smoothstep(.04, .42, ndv));    // dark outline keeps flowers apart
  float sky = .5 + .5 * n.y;
  vec3 face = mix(base, vec3(1., .84, .66), ink);
  base = mix(base * (1. - .55 * glow), face, ink);
  vec3 c = base * (vec3(1., .93, .85) * 2.2 * diff * mix(.10, 1., lit)
         + vec3(1., .45, .3) * back * mix(.25, 1., lit)
         + mix(vec3(.10, .07, .09), vec3(.30, .30, .36), sky) + .30 * ndv * ndv) * shade;
  c += vec3(1., .9, .85) * spec * lit * shade;
  c += (base * .8 + .05) * fres * max(0., dot(n, rim) + .35) * 1.5 * shade;
  c += vec3(1., .30, .14) * glow * (1. - ink) * .03 + face * ink * .22;
  c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14);
  color = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), .5 + .5 * ink);   // alpha: .5 solid, 1 lettering
}`;
/* Each cell takes the average colour under it and shows a slice of the running text */
const TEXT = `#version 300 es
precision highp float;
uniform sampler2D scene, words, deep; uniform vec2 lens; uniform vec2 cell, grid; uniform float time, high;
out vec4 color;
float dist(vec2 id){ return lens.y * 2. / (lens.x + 1. - 2. * textureLod(deep, (id + .5) / grid, 0.).r); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec2 px = vec2(gl_FragCoord.x, high - gl_FragCoord.y), id = floor(px / cell), in_ = fract(px / cell);
  ivec2 c = ivec2(int(id.x), int(grid.y - 1. - id.y) * 2);
  vec4 a = .5 * (texelFetch(scene, c, 3) + texelFetch(scene, c + ivec2(0, 1), 3));
  vec2 at = vec2(px.x / (cell.x * grid.x), 1. - px.y / (cell.y * grid.y));
  float big = smoothstep(.70, .86, textureLod(scene, at, 0.).a);
  float solid = min(1., a.a * 2.);
  float row = mod(id.y * 7., ${ROWS}.), scale = cell.y / ${ROW_H}.;
  vec2 uv = vec2((px.x / scale + id.y * 613.) / ${ROW_W}., (row + in_.y) / ${ROWS}.);
  float word = textureGrad(words, uv, vec2(1. / scale / ${ROW_W}., 0.), vec2(0., 1. / scale / ${ROWS * ROW_H}.)).r;
  vec3 o = vec3(0.);
  if (solid > .4) {
    vec3 k = a.rgb / solid;
    vec2 g = vec2(id.x, grid.y - 1. - id.y); float here = dist(g), front = here, around = 0.;
    for (int i = 0; i < 4; i++) { vec2 o4 = i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1); front = min(front, dist(g + o4)); }
    for (int i = 0; i < 12; i++) { float q = float(i) * 2.4; around += clamp(here - dist(g + vec2(cos(q) * 1.8, sin(q)) * (1.5 + .45 * float(i))), 0., .8); }
    k *= (1. - .55 * smoothstep(.10, .40, here - front)) * (1. - .75 * smoothstep(.05, .6, around / 12.));
    o = k * (.60 + .62 * word) + word * .05 * k;
    vec3 letter = vec3(1., .93, .82) * mix(.55, 1., smoothstep(.05, .6, max(k.r, k.g)));
    o = mix(o, letter * (.90 + .1 * word), big);
  } else {
    vec2 star = floor(px / (cell.y * 2.)), f = fract(px / (cell.y * 2.)) - .5;
    float h = hash(star), tw = .5 + .5 * sin(time * (.4 + h * 40. - floor(h * 40.)) + h * 900.);
    if (h > .986) o = vec3(1., .72, .42) * tw * .55 * max(step(abs(f.x), .05) * step(abs(f.y), .2), step(abs(f.y), .05) * step(abs(f.x), .2));
  }
  color = vec4(o, 1.);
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

  for (let k = 0; k < FLOWERS; k++) tulip(k);
  for (let k = 0; k < 13; k++) leaf(k, 13);
  for (let k = 0; k < 90; k++) spray(k, 90);
  paper(); ribbon();
  for (let k = 0; k < 34; k++) fallingPetal(k);

  const program = (vs, fs) => { const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t);
      gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    return {p, u: n => gl.getUniformLocation(p, n)}; };
  const main = program(VS, FS), dark = program(VS, DEPTH), type = program(QUAD, TEXT);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  [[3, 0], [3, 12], [4, 24], [4, 40]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 56, o); });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
  const total = index.length; verts.length = index.length = 0;

  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const smooth = t => { gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (aniso) gl.texParameterf(t, aniso.TEXTURE_MAX_ANISOTROPY_EXT, min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); };

  // Petal grain: three FFT-filtered noise fields
  const G = 256, fields = [smoothField(G, 34, 2.5), smoothField(G, 9, 5), smoothField(G, 20, 6)], rgba = new Uint8Array(G * G * 4);
  for (let i = 0; i < G * G; i++) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = max(0, min(255, 128 + fields[c][i] * 50));
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, G, G, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba); gl.generateMipmap(gl.TEXTURE_2D); smooth(gl.TEXTURE_2D);

  // Letters: one texture layer per language
  const A = gl.TEXTURE_2D_ARRAY, n = LETTERS.length;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(A, gl.createTexture());
  gl.texStorage3D(A, 10, gl.RG8, S, S, n); smooth(A);
  gl.texParameteri(A, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(A, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // Shadow map
  const M = 2048, shadow = gl.createTexture(), fb = gl.createFramebuffer(), D = gl.TEXTURE_2D;
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(D, shadow); gl.texStorage2D(D, 1, gl.DEPTH_COMPONENT24, M, M);
  gl.texParameteri(D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, D, shadow, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);

  // Running text
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(D, gl.createTexture());
  gl.texImage2D(D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, runningText()); gl.generateMipmap(D); smooth(D);

  // Off-screen picture: 8 x 16 samples per text cell, so mip level 3 is the cell average
  const multi = gl.createFramebuffer(), flat = gl.createFramebuffer(), rbc = gl.createRenderbuffer(), rbd = gl.createRenderbuffer();
  let picture = null, depth = null, cw = 0, ch = 0, cols = 0, rows = 0;
  function resize(w, h, dpr) {
    canvas.width = w; canvas.height = h;
    ch = Math.round(max(5.5, min(10, min(innerWidth * 1.35, innerHeight) / 140)) * dpr); cw = Math.round(ch * .56);
    cols = Math.ceil(w / cw); rows = Math.ceil(h / ch);
    const W = cols * 8, HH = rows * 16, n = min(4, gl.getParameter(gl.MAX_SAMPLES));
    gl.deleteTexture(picture); picture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(D, picture); gl.texStorage2D(D, 4, gl.RGBA8, W, HH);
    gl.texParameteri(D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST); gl.texParameteri(D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, flat); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, D, picture, 0);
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
    if (k) { yaw += k[0]; pitch += k[1]; } else if (e.key == '+' || e.key == '=') zoom *= 1.1; else if (e.key == '-') zoom /= 1.1; else return;
    e.preventDefault(); clampView(); };

  function frame(ms) {
    const t = ms / 1000, dt = min(.05, t - last); last = t;
    if (!frozen && !fingers.size) swing += dt;          // sways left and right so the wrap stays in front
    const turn = yaw + .55 * sin(swing * .28);
    const dpr = min(devicePixelRatio || 1, 2), w = max(1, innerWidth * dpr | 0), h = max(1, innerHeight * dpr | 0);
    if (canvas.width != w || canvas.height != h) resize(w, h, dpr);
    const aspect = cols * cw / (rows * ch), fov = .5, focal = 1 / Math.tan(fov / 2);
    const dist = max(3.75, 3.35 / aspect) * focal / zoom + 1.2;
    const mid = [0, mix(-1.32, -.1, min(1, max(0, (zoom - 1) / 1.2))), 0];
    const dir = (y, p) => [sin(y) * cos(p), sin(p), cos(y) * cos(p)];
    const eye = V.add(mid, dir(-turn, pitch), dist), sun = dir(-turn - .62, .80), rim = dir(-turn + 2.5, .5);
    const near = max(.3, dist - 5.5), far = dist + 6;
    const view = mul([focal / aspect, 0, 0, 0, 0, focal, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0], look(eye, mid));
    const B = 4.3, light = mul([1 / B, 0, 0, 0, 0, 1 / B, 0, 0, 0, 0, -1 / 6, 0, 0, 0, -10 / 6, 1], look(V.add([0, -1.5, 0], sun, 10), [0, -1.5, 0]));
    const clock = frozen ? 0 : t;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, M, M); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(dark.p); gl.uniformMatrix4fv(dark.u('view'), false, light); gl.uniform1f(dark.u('time'), clock);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(D, null);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); gl.drawElements(gl.TRIANGLES, total, gl.UNSIGNED_INT, 0); gl.disable(gl.POLYGON_OFFSET_FILL);

    gl.bindFramebuffer(gl.FRAMEBUFFER, multi); gl.viewport(0, 0, cols * 8, rows * 16); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(D, shadow); gl.useProgram(main.p);
    gl.uniformMatrix4fv(main.u('view'), false, view); gl.uniformMatrix4fv(main.u('light'), false, light);
    gl.uniform3fv(main.u('eye'), eye); gl.uniform3fv(main.u('sun'), sun); gl.uniform3fv(main.u('rim'), rim); gl.uniform1f(main.u('time'), clock);
    gl.uniform1i(main.u('letters'), 0); gl.uniform1i(main.u('grain'), 1); gl.uniform1i(main.u('shadow'), 2);
    gl.drawElements(gl.TRIANGLES, total, gl.UNSIGNED_INT, 0);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, multi); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat);
    gl.blitFramebuffer(0, 0, cols * 8, rows * 16, 0, 0, cols * 8, rows * 16, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(D, picture); gl.generateMipmap(D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(type.p); gl.uniform1i(type.u('scene'), 4); gl.uniform1i(type.u('words'), 3); gl.uniform1i(type.u('deep'), 5);
    gl.uniform2f(type.u('lens'), (far + near) / (far - near), far * near / (far - near));
    gl.uniform2f(type.u('cell'), cw, ch); gl.uniform2f(type.u('grid'), cols, rows); gl.uniform1f(type.u('time'), clock); gl.uniform1f(type.u('high'), h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    requestAnimationFrame(frame);
  }

  let i = 0;                                          // two languages per step keeps the page responsive
  (function write() {
    if (i >= n) { gl.activeTexture(gl.TEXTURE0); gl.generateMipmap(A); msg.remove(); canvas.classList.add('on'); requestAnimationFrame(frame);
      document.documentElement.dataset.ready = 1; return; }
    const pair = letterLayers(LETTERS[i], LETTERS[i + 1]);
    gl.activeTexture(gl.TEXTURE0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    pair.forEach((d, j) => i + j < n && gl.texSubImage3D(A, 0, 0, 0, i + j, S, S, 1, gl.RG, gl.UNSIGNED_BYTE, d));
    i += 2; msg.textContent = `Writing “I love you”… ${min(i, n)} of ${n}`; setTimeout(write);
  })();
}
setTimeout(start, 30);
