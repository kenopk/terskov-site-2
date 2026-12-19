// Папиллярный рисунок, сгенерированный кодом: поле фазы φ(u,v) → гребни cos(2πφ/λ) > t, обрезка по контуру подушечки.
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/**
 * Треугольники [[u,v]×3] рисунка подушечки в мм: u — поперёк пальца, v — к кончику; центр подушечки — (0, 0).
 * W×H — габарит подушечки, pitch — шаг гребней, cell — шаг сетки (гладкость кромок), t — порог (толщина гребня).
 */
export function fingerprintPattern({ W = 15.5, H = 18.6, pitch = 0.86, cell = 0.21, t = 0.28 } = {}) {
  const a0 = W / 2, b0 = H / 2;
  // контур подушечки: овал, к кончику (v > 0) чуть уже; край — с лёгкой неровностью
  const mask = (u, v) => {
    const a = a0 * (1 - 0.09 * (v / b0));
    const e = (u / a) ** 2 + (v / b0) ** 2;
    const ang = Math.atan2(v, u);
    return 1 - Math.sqrt(e) + 0.012 * Math.sin(7 * ang + 0.6) + 0.008 * Math.sin(13 * ang);
  };
  // минуции: окончания и разрывы гребней (детерминированно)
  const minutiae = [[-3.1, 3.4], [2.6, -2.2], [-1.2, -5.3], [4.1, 4.0], [0.8, 6.3], [-4.6, -1.0], [3.3, -6.0], [-2.2, 0.4]];
  const phase = (u, v) => {
    const uw = u + 0.32 * Math.sin(0.5 * v + 0.9) + 0.12 * Math.sin(1.3 * v);
    const vw = v + 0.22 * Math.sin(0.45 * u - 0.3);
    const cu = 0.4, cv = 1.3;
    const du = uw - cu, dv = vw - cv;
    const ang = Math.atan2(dv, du);
    const rho = Math.hypot(du, dv / 1.3) * (1 + 0.035 * Math.sin(2 * ang + 0.7));
    // дуги у основания: поперёк пальца, выгнуты к кончику
    const arch = (cv - vw) * 1.0 + 0.06 * du * du + 2.2;
    const k = 0.7; // мягкий максимум: витки ядра переходят в дуги основания через «дельту»
    const mx = Math.max(rho, arch);
    return mx + k * Math.log(Math.exp((rho - mx) / k) + Math.exp((arch - mx) / k));
  };
  const ridge = (u, v) => {
    let s = Math.cos((2 * Math.PI * phase(u, v)) / pitch);
    for (const [mu, mv] of minutiae) s -= 1.6 * Math.exp(-((u - mu) ** 2 + (v - mv) ** 2) / 0.09);
    const m = mask(u, v);
    s -= 1.4 * (1 - sstep(0.0, 0.11, m)); // к краю гребни тоньше и рвутся
    return s - t;
  };
  const nu = Math.ceil(W / cell) + 2, nv = Math.ceil(H / cell) + 2;
  const U = (i) => -W / 2 - cell + i * cell, V = (j) => -H / 2 - cell + j * cell;
  const S = new Float32Array((nu + 1) * (nv + 1)), M = new Float32Array((nu + 1) * (nv + 1));
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { S[j * (nu + 1) + i] = ridge(U(i), V(j)); M[j * (nu + 1) + i] = mask(U(i), V(j)); }
  const clip = (poly, k) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const ia = A[k] >= 0, ib = B[k] >= 0;
      if (ia) out.push(A);
      if (ia !== ib) { const f = A[k] / (A[k] - B[k]); out.push(A.map((x, n) => x + (B[n] - x) * f)); }
    }
    return out;
  };
  const tris = []; // [u,v] тройки
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const p = (ii, jj) => [U(ii), V(jj), S[jj * (nu + 1) + ii], M[jj * (nu + 1) + ii]];
    const q = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)];
    for (const tri of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]) {
      if (tri.every((x) => x[2] < 0 || x[3] < 0)) continue;
      let poly = clip(tri, 3);
      if (poly.length < 3) continue;
      poly = clip(poly, 2);
      for (let n = 1; n + 1 < poly.length; n++) tris.push([poly[0], poly[n], poly[n + 1]].map((x) => [x[0], x[1]]));
    }
  }
  return tris;
}
