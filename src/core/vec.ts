/** Double-precision vector and quaternion helpers. Everything is value-style: inputs are never mutated. */
export interface V3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const clone = (a: V3): V3 => ({ x: a.x, y: a.y, z: a.z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
/** a + b * s */
export const addS = (a: V3, b: V3, s: number): V3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const neg = (a: V3): V3 => ({ x: -a.x, y: -a.y, z: -a.z });
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len2 = (a: V3): number => a.x * a.x + a.y * a.y + a.z * a.z;
export const len = (a: V3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const dist = (a: V3, b: V3): number => len(sub(a, b));
export const norm = (a: V3): V3 => {
  const l = len(a);
  return l > 0 ? scale(a, 1 / l) : v3(0, 0, 0);
};
export const lerp3 = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});
export const angleBetween = (a: V3, b: V3): number => Math.atan2(len(cross(a, b)), dot(a, b));
/** Any unit vector perpendicular to a. */
export const anyPerp = (a: V3): V3 => norm(Math.abs(a.y) < 0.9 * len(a) ? cross(a, v3(0, 1, 0)) : cross(a, v3(1, 0, 0)));
/** Component of a perpendicular to unit vector n. */
export const reject = (a: V3, n: V3): V3 => addS(a, n, -dot(a, n));

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const quat = (x = 0, y = 0, z = 0, w = 1): Quat => ({ x, y, z, w });
export const qmul = (a: Quat, b: Quat): Quat => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});
export const qconj = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
export const qnorm = (q: Quat): Quat => {
  const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
};
export const qaxis = (axis: V3, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) };
};
/** Rotate v by q (local to world when q is an orientation). */
export const qrot = (q: Quat, v: V3): V3 => {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
};
export const qrotInv = (q: Quat, v: V3): V3 => qrot({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);
/** Shortest rotation carrying unit vector a to unit vector b. */
export const qbetween = (a: V3, b: V3): Quat => {
  const d = dot(a, b);
  if (d < -0.999999999) return qaxis(anyPerp(a), Math.PI);
  const c = cross(a, b);
  return qnorm({ x: c.x, y: c.y, z: c.z, w: 1 + d });
};
/** Orientation whose local X, Y, Z axes are the given orthonormal world vectors. */
export const qbasis = (x: V3, y: V3, z: V3): Quat => {
  const t = x.x + y.y + z.z;
  let q: Quat;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    q = { w: s / 4, x: (y.z - z.y) / s, y: (z.x - x.z) / s, z: (x.y - y.x) / s };
  } else if (x.x > y.y && x.x > z.z) {
    const s = Math.sqrt(1 + x.x - y.y - z.z) * 2;
    q = { w: (y.z - z.y) / s, x: s / 4, y: (y.x + x.y) / s, z: (z.x + x.z) / s };
  } else if (y.y > z.z) {
    const s = Math.sqrt(1 + y.y - x.x - z.z) * 2;
    q = { w: (z.x - x.z) / s, x: (y.x + x.y) / s, y: s / 4, z: (z.y + y.z) / s };
  } else {
    const s = Math.sqrt(1 + z.z - x.x - y.y) * 2;
    q = { w: (x.y - y.x) / s, x: (z.x + x.z) / s, y: (z.y + y.z) / s, z: s / 4 };
  }
  return qnorm(q);
};
export const qslerp = (a: Quat, b: Quat, t: number): Quat => {
  let d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const s = d < 0 ? -1 : 1;
  d *= s;
  let ka = 1 - t;
  let kb = t;
  if (d < 0.9995) {
    const th = Math.acos(d);
    const sn = Math.sin(th);
    ka = Math.sin(ka * th) / sn;
    kb = Math.sin(kb * th) / sn;
  }
  kb *= s;
  return qnorm({ x: a.x * ka + b.x * kb, y: a.y * ka + b.y * kb, z: a.z * ka + b.z * kb, w: a.w * ka + b.w * kb });
};
export const qyaw = (angle: number): Quat => ({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) });
/** Rotate v about +Y by angle. */
export const rotY = (v: V3, angle: number): V3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c };
};

/** Symmetric 3x3 matrix, used for inertia tensors. */
export interface Sym3 { xx: number; yy: number; zz: number; xy: number; xz: number; yz: number }
export const symMul = (m: Sym3, v: V3): V3 => ({
  x: m.xx * v.x + m.xy * v.y + m.xz * v.z,
  y: m.xy * v.x + m.yy * v.y + m.yz * v.z,
  z: m.xz * v.x + m.yz * v.y + m.zz * v.z,
});
export const symInv = (m: Sym3): Sym3 => {
  const a = m.yy * m.zz - m.yz * m.yz;
  const b = m.xz * m.yz - m.xy * m.zz;
  const c = m.xy * m.yz - m.xz * m.yy;
  const det = m.xx * a + m.xy * b + m.xz * c;
  const k = 1 / det;
  return {
    xx: a * k,
    xy: b * k,
    xz: c * k,
    yy: (m.xx * m.zz - m.xz * m.xz) * k,
    yz: (m.xy * m.xz - m.xx * m.yz) * k,
    zz: (m.xx * m.yy - m.xy * m.xy) * k,
  };
};
