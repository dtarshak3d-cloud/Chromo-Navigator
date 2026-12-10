/**
 * scanner3d.js
 * Автономный 3D-парсер (.PLY с цветом вершин и .OBJ) + 3D-вьюер и экспортёр для Exocad
 */

const Scanner3D = {
  // Парсинг текстового и бинарного PLY с Vertex Color
  async parsePLY(file) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const headerText = new TextDecoder().decode(bytes.subarray(0, Math.min(4096, bytes.length)));
    const endIdx = headerText.indexOf('end_header');
    if (endIdx === -1) throw new Error('Некорректный заголовок PLY');

    const headerLines = headerText.substring(0, endIdx).split(/\r?\n/);
    let format = 'ascii', vertexCount = 0;
    const props = [];
    let inVertex = false;

    for (const line of headerLines) {
      const parts = line.trim().split(/\s+/);
      if (parts[0] === 'format') format = parts[1];
      else if (parts[0] === 'element') {
        inVertex = (parts[1] === 'vertex');
        if (inVertex) vertexCount = parseInt(parts[2], 10);
      } else if (parts[0] === 'property' && inVertex) {
        props.push({ type: parts[1], name: parts[2] });
      }
    }

    const headerByteLen = new TextEncoder().encode(headerText.substring(0, endIdx + 10)).length + (bytes[endIdx + 10] === 13 ? 2 : 1);
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Uint8Array(vertexCount * 3);
    const origColors = new Uint8Array(vertexCount * 3);

    const xi = props.findIndex(p => p.name === 'x'), yi = props.findIndex(p => p.name === 'y'), zi = props.findIndex(p => p.name === 'z');
    const ri = props.findIndex(p => p.name === 'red' || p.name === 'r');
    const gi = props.findIndex(p => p.name === 'green' || p.name === 'g');
    const bi = props.findIndex(p => p.name === 'blue' || p.name === 'b');

    if (format === 'ascii') {
      const bodyLines = new TextDecoder().decode(bytes.subarray(headerByteLen)).trim().split(/\r?\n/);
      for (let i = 0; i < vertexCount; i++) {
        const v = bodyLines[i].trim().split(/\s+/);
        positions[i * 3] = parseFloat(v[xi]); positions[i * 3 + 1] = parseFloat(v[yi]); positions[i * 3 + 2] = parseFloat(v[zi]);
        const r = ri >= 0 ? parseInt(v[ri], 10) : 210;
        const g = gi >= 0 ? parseInt(v[gi], 10) : 205;
        const b = bi >= 0 ? parseInt(v[bi], 10) : 195;
        colors[i * 3] = origColors[i * 3] = r;
        colors[i * 3 + 1] = origColors[i * 3 + 1] = g;
        colors[i * 3 + 2] = origColors[i * 3 + 2] = b;
      }
    } else {
      const view = new DataView(buffer);
      const little = format === 'binary_little_endian';
      const typeSizes = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
      const stride = props.reduce((s, p) => s + (typeSizes[p.type] || 4), 0);
      const propOffsets = [];
      let cur = 0;
      props.forEach(p => { propOffsets.push(cur); cur += (typeSizes[p.type] || 4); });

      for (let i = 0; i < vertexCount; i++) {
        const base = headerByteLen + i * stride;
        positions[i * 3] = view.getFloat32(base + propOffsets[xi], little);
        positions[i * 3 + 1] = view.getFloat32(base + propOffsets[yi], little);
        positions[i * 3 + 2] = view.getFloat32(base + propOffsets[zi], little);
        const r = ri >= 0 ? view.getUint8(base + propOffsets[ri]) : 210;
        const g = gi >= 0 ? view.getUint8(base + propOffsets[gi]) : 205;
        const b = bi >= 0 ? view.getUint8(base + propOffsets[bi]) : 195;
        colors[i * 3] = origColors[i * 3] = r;
        colors[i * 3 + 1] = origColors[i * 3 + 1] = g;
        colors[i * 3 + 2] = origColors[i * 3 + 2] = b;
      }
    }

    return { vertexCount, positions, colors, origColors };
  },
  // Парсинг текстового OBJ (с цветом вершин v x y z r g b или стандартных вершин)
  async parseOBJ(file) {
    const text = await file.text();
    const lines = text.split(/\r?\n/);
    const posArr = [], colArr = [];
    for (const line of lines) {
      const p = line.trim().split(/\s+/);
      if (p[0] === 'v') {
        posArr.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
        const hasCol = p.length >= 7;
        const r = hasCol ? Math.round(parseFloat(p[4]) * (parseFloat(p[4]) <= 1 ? 255 : 1)) : 215;
        const g = hasCol ? Math.round(parseFloat(p[5]) * (parseFloat(p[5]) <= 1 ? 255 : 1)) : 210;
        const b = hasCol ? Math.round(parseFloat(p[6]) * (parseFloat(p[6]) <= 1 ? 255 : 1)) : 200;
        colArr.push(r, g, b);
      }
    }
    const vertexCount = posArr.length / 3;
    const positions = new Float32Array(posArr);
    const colors = new Uint8Array(colArr);
    const origColors = new Uint8Array(colArr);
    return { vertexCount, positions, colors, origColors };
  },

  // Нормализация центра и масштаба 3D-скана
  normalizeMesh(mesh) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < mesh.vertexCount; i++) {
      const x = mesh.positions[i * 3], y = mesh.positions[i * 3 + 1], z = mesh.positions[i * 3 + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
    const maxDim = Math.max(maxX - minX, maxY - minY, maxZ - minZ) || 1;
    mesh.center = { cx, cy, cz };
    mesh.scale = 180 / maxDim;
  },

  // Отрисовка 3D-скана с адаптивной плотностью (без дыр при приближении)
  renderMeshToCanvas(canvas, mesh, rotX, rotY, zoom = 1) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width = 520;
    const h = canvas.height = 360;
    const imgData = ctx.createImageData(w, h);
    const buf = imgData.data;
    for (let i = 0; i < buf.length; i += 4) { buf[i] = 28; buf[i + 1] = 28; buf[i + 2] = 30; buf[i + 3] = 255; }

    const zBuf = new Float32Array(w * h);
    zBuf.fill(-Infinity);
    const vIdxBuf = new Int32Array(w * h);
    vIdxBuf.fill(-1);

    const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
    const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    const { cx, cy, cz } = mesh.center;
    const sc = mesh.scale * zoom;

    const rad = Math.min(5, Math.max(1, Math.floor(1.4 * zoom)));

    for (let i = 0; i < mesh.vertexCount; i++) {
      const x0 = (mesh.positions[i * 3] - cx) * sc;
      const y0 = (mesh.positions[i * 3 + 1] - cy) * sc;
      const z0 = (mesh.positions[i * 3 + 2] - cz) * sc;

      const x1 = x0 * cosY + z0 * sinY;
      const z1 = -x0 * sinY + z0 * cosY;
      const y2 = y0 * cosX - z1 * sinX;
      const z2 = y0 * sinX + z1 * cosX;

      const sx = Math.round(w / 2 + x1);
      const sy = Math.round(h / 2 - y2);
      if (sx < rad || sx >= w - rad || sy < rad || sy >= h - rad) continue;

      const r = mesh.colors[i * 3], g = mesh.colors[i * 3 + 1], b = mesh.colors[i * 3 + 2];
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const idx = (sy + dy) * w + (sx + dx);
          if (z2 > zBuf[idx]) {
            zBuf[idx] = z2;
            vIdxBuf[idx] = i;
            const p = idx * 4;
            buf[p] = r; buf[p + 1] = g; buf[p + 2] = b;
          }
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return vIdxBuf;
  },

  // Экспорт откалиброванного 3D-скана в .PLY для Exocad / 3Shape
  exportCalibratedPLY(mesh) {
    const header = `ply\nformat ascii 1.0\ncomment Calibrated by Dt. Arshak Petrosyan WORKSHOP (D50)\nelement vertex ${mesh.vertexCount}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n`;
    const lines = [header];
    for (let i = 0; i < mesh.vertexCount; i++) {
      lines.push(`${mesh.positions[i * 3].toFixed(4)} ${mesh.positions[i * 3 + 1].toFixed(4)} ${mesh.positions[i * 3 + 2].toFixed(4)} ${mesh.colors[i * 3]} ${mesh.colors[i * 3 + 1]} ${mesh.colors[i * 3 + 2]}\n`);
    }
    return new Blob(lines, { type: 'application/octet-stream' });
  }
};
