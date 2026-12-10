/**
 * colorMath.js
 * Колориметрическое ядро «Хроматического навигатора»
 * Стандарт освещения: CIE D50 (2° наблюдатель) — синхронизировано с Linshang LS372
 */

const ColorMath = {
  D50: { X: 0.96422, Y: 1.00000, Z: 0.82521 },

  srgbToLinear(c) {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  },

  linearToSrgb(v) {
    const clamped = Math.max(0, Math.min(1, v));
    const s = clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(s * 255);
  },

  linearRgbToXyzD50(r, g, b) {
    return {
      X: r * 0.4360747 + g * 0.3850649 + b * 0.1430804,
      Y: r * 0.2225045 + g * 0.7168786 + b * 0.0606169,
      Z: r * 0.0139322 + g * 0.0971045 + b * 0.7141733
    };
  },

  xyzD50ToLinearRgb(X, Y, Z) {
    return {
      r:  X * 3.1338561 - Y * 1.6168667 - Z * 0.4906146,
      g: -X * 0.9787684 + Y * 1.9161415 + Z * 0.0334540,
      b:  X * 0.0719453 - Y * 0.2289914 + Z * 1.4052427
    };
  },

  xyzToLab({ X, Y, Z }) {
    const epsilon = 216 / 24389;
    const kappa = 24389 / 27;

    const fx = X / this.D50.X;
    const fy = Y / this.D50.Y;
    const fz = Z / this.D50.Z;

    const xr = fx > epsilon ? Math.cbrt(fx) : (kappa * fx + 16) / 116;
    const yr = fy > epsilon ? Math.cbrt(fy) : (kappa * fy + 16) / 116;
    const zr = fz > epsilon ? Math.cbrt(fz) : (kappa * fz + 16) / 116;

    return {
      L: 116 * yr - 16,
      a: 500 * (xr - yr),
      b: 200 * (yr - zr)
    };
  },

  labToXyz({ L, a, b }) {
    const epsilon = 216 / 24389;
    const kappa = 24389 / 27;

    const fy = (L + 16) / 116;
    const fx = a / 500 + fy;
    const fz = fy - b / 200;

    const xr = Math.pow(fx, 3) > epsilon ? Math.pow(fx, 3) : (116 * fx - 16) / kappa;
    const yr = L > kappa * epsilon ? Math.pow((L + 16) / 116, 3) : L / kappa;
    const zr = Math.pow(fz, 3) > epsilon ? Math.pow(fz, 3) : (116 * fz - 16) / kappa;

    return {
      X: xr * this.D50.X,
      Y: yr * this.D50.Y,
      Z: zr * this.D50.Z
    };
  },

  rgbToLab(r, g, b) {
    const linR = this.srgbToLinear(r);
    const linG = this.srgbToLinear(g);
    const linB = this.srgbToLinear(b);
    const xyz = this.linearRgbToXyzD50(linR, linG, linB);
    return this.xyzToLab(xyz);
  },

  labToRgb(lab) {
    const xyz = this.labToXyz(lab);
    const lin = this.xyzD50ToLinearRgb(xyz.X, xyz.Y, xyz.Z);
    return {
      r: this.linearToSrgb(lin.r),
      g: this.linearToSrgb(lin.g),
      b: this.linearToSrgb(lin.b)
    };
  },

  deltaE2000(lab1, lab2) {
    const { L: L1, a: a1, b: b1 } = lab1;
    const { L: L2, a: a2, b: b2 } = lab2;
    const rad2deg = (rad) => (rad * 180) / Math.PI;
    const deg2rad = (deg) => (deg * Math.PI) / 180;

    const C1 = Math.sqrt(a1 * a1 + b1 * b1);
    const C2 = Math.sqrt(a2 * a2 + b2 * b2);
    const Cbar = (C1 + C2) / 2;

    const G = 0.5 * (1 - Math.sqrt(Math.pow(Cbar, 7) / (Math.pow(Cbar, 7) + Math.pow(25, 7))));
    const a1p = (1 + G) * a1;
    const a2p = (1 + G) * a2;

    const C1p = Math.sqrt(a1p * a1p + b1 * b1);
    const C2p = Math.sqrt(a2p * a2p + b2 * b2);

    const h1p = (b1 === 0 && a1p === 0) ? 0 : (rad2deg(Math.atan2(b1, a1p)) + 360) % 360;
    const h2p = (b2 === 0 && a2p === 0) ? 0 : (rad2deg(Math.atan2(b2, a2p)) + 360) % 360;

    const dLp = L2 - L1;
    const dCp = C2p - C1p;

    let dhp = 0;
    if (C1p * C2p !== 0) {
      if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
      else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
      else dhp = h2p - h1p + 360;
    }
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(deg2rad(dhp / 2));

    const Lbarp = (L1 + L2) / 2;
    const Cbarp = (C1p + C2p) / 2;

    let hbarp = h1p + h2p;
    if (C1p * C2p !== 0) {
      if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
      else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
      else hbarp = (h1p + h2p - 360) / 2;
    }

    const T = 1 - 0.17 * Math.cos(deg2rad(hbarp - 30)) +
                  0.24 * Math.cos(deg2rad(2 * hbarp)) +
                  0.32 * Math.cos(deg2rad(3 * hbarp + 6)) -
                  0.20 * Math.cos(deg2rad(4 * hbarp - 63));

    const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
    const RC = 2 * Math.sqrt(Math.pow(Cbarp, 7) / (Math.pow(Cbarp, 7) + Math.pow(25, 7)));
    const SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
    const SC = 1 + 0.045 * Cbarp;
    const SH = 1 + 0.015 * Cbarp * T;
    const RT = -Math.sin(deg2rad(2 * dTheta)) * RC;

    return Math.sqrt(
      Math.pow(dLp / SL, 2) +
      Math.pow(dCp / SC, 2) +
      Math.pow(dHp / SH, 2) +
      RT * (dCp / SC) * (dHp / SH)
    );
  }
};
