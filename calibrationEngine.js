/**
 * calibrationEngine.js
 * Движок калибровки гибридного прибора Dt. Arshak Petrosyan WORKSHOP
 */

class CalibrationEngine {
  constructor() {
    const saved = localStorage.getItem('chromatic_nav_profile_v5');
    this.profile = saved ? JSON.parse(saved) : this.getDefaultProfile();
    this.photoTransform = null;
    this.scannerMatrix = null;
    this.isRawLinear = false;
  }

  getDefaultProfile() {
    return {
      deviceName: 'Dt. Arshak Petrosyan WORKSHOP — Hybrid Calibrator',
      geometrySpec: { octagonInnerDiameterMm: 7.0, colorimeterApertureMm: 4.0, illuminant: 'D50 / 2°' },
      petals: [
        { id: 'petal_black', role: 'black', label: '1. Чёрный эталон', lab: { L: 16.5, a: 0.2,  b: -0.4 } },
        { id: 'petal_white', role: 'white', label: '2. Белый эталон',  lab: { L: 93.8, a: -0.5, b: 1.8 } },
        { id: 'petal_gray',  role: 'gray',  label: '3. Серый эталон',  lab: { L: 51.2, a: -0.8, b: -1.2 } }
      ],
      octagons: [
        { id: 'oct_1', label: 'Октагон 1: Белый (База)', lab: { L: 88.0, a: -0.3, b: 1.5 } },
        { id: 'oct_2', label: 'Октагон 2: Нейтральный серый', lab: { L: 56.0, a: 0.0, b: 0.0 } },
        { id: 'oct_3', label: 'Октагон 3: Жёлтый (Дентин +b*)', lab: { L: 72.0, a: 2.5, b: 24.0 } },
        { id: 'oct_4', label: 'Октагон 4: Розовый (Десна +a*)', lab: { L: 60.0, a: 22.0, b: 9.0 } },
        { id: 'oct_5', label: 'Октагон 5: Светло-голубой (-b*)', lab: { L: 74.0, a: -4.5, b: -11.0 } }
      ],
      referenceShades: [
        { id: 'rs_1', label: 'RS 1 (Reference Shade 1)', lab: { L: 78.0, a: 1.0, b: 12.0 } },
        { id: 'rs_2', label: 'RS 2 (Reference Shade 2)', lab: { L: 75.0, a: 1.8, b: 15.0 } },
        { id: 'rs_3', label: 'RS 3 (Reference Shade 3)', lab: { L: 72.0, a: 2.5, b: 18.0 } },
        { id: 'rs_4', label: 'RS 4 (Reference Shade 4)', lab: { L: 69.0, a: 3.2, b: 20.5 } },
        { id: 'rs_5', label: 'RS 5 (Reference Shade 5)', lab: { L: 66.0, a: 4.0, b: 22.5 } },
        { id: 'rs_6', label: 'RS 6 (Reference Shade 6)', lab: { L: 63.0, a: 4.8, b: 24.0 } },
        { id: 'rs_7', label: 'RS 7 (Reference Shade 7)', lab: { L: 60.0, a: 5.5, b: 25.0 } },
        { id: 'rs_8', label: 'RS 8 (Reference Shade 8)', lab: { L: 56.0, a: 6.2, b: 23.0 } },
        { id: 'rs_9', label: 'RS 9 (Reference Shade 9)', lab: { L: 52.0, a: 7.0, b: 20.0 } }
      ]
    };
  }

  toLinearInput(c) { return this.isRawLinear ? (c / 255) : ColorMath.srgbToLinear(c); }

  calibratePhotoFromPetals(sampledRgb) {
    const getLin = (rgb) => ({ r: this.toLinearInput(rgb.r), g: this.toLinearInput(rgb.g), b: this.toLinearInput(rgb.b) });
    const wXyz = ColorMath.labToXyz(this.profile.petals.find(p => p.role === 'white').lab);
    const gXyz = ColorMath.labToXyz(this.profile.petals.find(p => p.role === 'gray').lab);
    const bXyz = ColorMath.labToXyz(this.profile.petals.find(p => p.role === 'black').lab);

    const tW = ColorMath.xyzD50ToLinearRgb(wXyz.X, wXyz.Y, wXyz.Z);
    const tG = ColorMath.xyzD50ToLinearRgb(gXyz.X, gXyz.Y, gXyz.Z);
    const tB = ColorMath.xyzD50ToLinearRgb(bXyz.X, bXyz.Y, bXyz.Z);
    const sW = getLin(sampledRgb.white), sG = getLin(sampledRgb.gray), sB = getLin(sampledRgb.black);

    const wbGain = {
      r: Math.max(0.4, Math.min(3.5, (tW.r - tB.r) / Math.max(0.02, sW.r - sB.r))),
      g: Math.max(0.4, Math.min(3.5, (tW.g - tB.g) / Math.max(0.02, sW.g - sB.g))),
      b: Math.max(0.4, Math.min(3.5, (tW.b - tB.b) / Math.max(0.02, sW.b - sB.b)))
    };

    const sGrayLum = ((sG.r - sB.r) * wbGain.r + (sG.g - sB.g) * wbGain.g + (sG.b - sB.b) * wbGain.b) / 3;
    const tWhiteLum = ((tW.r - tB.r) + (tW.g - tB.g) + (tW.b - tB.b)) / 3;
    const tGrayLum = ((tG.r - tB.r) + (tG.g - tB.g) + (tG.b - tB.b)) / 3;

    const normS = Math.max(0.05, Math.min(0.95, sGrayLum / Math.max(0.05, tWhiteLum)));
    const normT = Math.max(0.05, Math.min(0.95, tGrayLum / Math.max(0.05, tWhiteLum)));
    const sharedGamma = Math.max(0.6, Math.min(1.5, Math.log(normT) / Math.log(normS)));

    this.photoTransform = { blackOffset: sB, targetBlack: tB, wbGain, tWhiteLum, sharedGamma };
    return this.photoTransform;
  }

  applyPhotoCalibrationToPixel(r, g, b) {
    if (!this.photoTransform) return { r, g, b };
    const { blackOffset, targetBlack, wbGain, tWhiteLum, sharedGamma } = this.photoTransform;
    const corr = (v, sB, tB, gain) => {
      const lin = this.toLinearInput(v);
      const balanced = Math.max(0, (lin - sB) * gain);
      const norm = balanced / Math.max(0.05, tWhiteLum);
      return ColorMath.linearToSrgb(Math.pow(norm, sharedGamma) * tWhiteLum + tB);
    };
    return { r: corr(r, blackOffset.r, targetBlack.r, wbGain.r), g: corr(g, blackOffset.g, targetBlack.g, wbGain.g), b: corr(b, blackOffset.b, targetBlack.b, wbGain.b) };
  }

  calibrateScannerFromOctagons(sampledOctagonsRgb) {
    if (sampledOctagonsRgb.length !== 5) throw new Error('Требуется 5 замеров с октагонов.');
    const S = sampledOctagonsRgb.map(rgb => [ColorMath.srgbToLinear(rgb.r), ColorMath.srgbToLinear(rgb.g), ColorMath.srgbToLinear(rgb.b)]);
    const T = this.profile.octagons.map(o => { const xyz = ColorMath.labToXyz(o.lab); const lin = ColorMath.xyzD50ToLinearRgb(xyz.X, xyz.Y, xyz.Z); return [lin.r, lin.g, lin.b]; });
    const lambda = 1e-4, StS = [[0,0,0],[0,0,0],[0,0,0]], StT = [[0,0,0],[0,0,0],[0,0,0]];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        let sumS = 0, sumT = 0;
        for (let k = 0; k < 5; k++) { sumS += S[k][i] * S[k][j]; sumT += S[k][i] * T[k][j]; }
        StS[i][j] = sumS + (i === j ? lambda : 0); StT[i][j] = sumT;
      }
    }
    const inv = this._invert3x3(StS), M = [[0,0,0],[0,0,0],[0,0,0]];
    for (let outCh = 0; outCh < 3; outCh++) {
      for (let inCh = 0; inCh < 3; inCh++) M[outCh][inCh] = inv[inCh][0] * StT[0][outCh] + inv[inCh][1] * StT[1][outCh] + inv[inCh][2] * StT[2][outCh];
    }
    this.scannerMatrix = M; return M;
  }

  applyScannerCalibrationToPixel(r, g, b) {
    if (!this.scannerMatrix) return { r, g, b };
    const lr = ColorMath.srgbToLinear(r), lg = ColorMath.srgbToLinear(g), lb = ColorMath.srgbToLinear(b), M = this.scannerMatrix;
    return { r: ColorMath.linearToSrgb(M[0][0]*lr + M[0][1]*lg + M[0][2]*lb), g: ColorMath.linearToSrgb(M[1][0]*lr + M[1][1]*lg + M[1][2]*lb), b: ColorMath.linearToSrgb(M[2][0]*lr + M[2][1]*lg + M[2][2]*lb) };
  }

  _invert3x3(m) {
    const [a,b,c] = m[0], [d,e,f] = m[1], [g,h,i] = m[2];
    const det = a*(e*i - f*h) - b*(d*i - f*g) + c*(d*h - e*g);
    if (Math.abs(det) < 1e-10) throw new Error('Вырожденная матрица');
    const id = 1 / det;
    return [[(e*i - f*h)*id, (c*h - b*i)*id, (b*f - c*e)*id], [(f*g - d*i)*id, (a*i - c*g)*id, (c*d - a*f)*id], [(d*h - e*g)*id, (b*g - a*h)*id, (a*e - b*d)*id]];
  }
}
