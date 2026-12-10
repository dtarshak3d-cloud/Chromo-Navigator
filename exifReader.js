/**
 * exifReader.js
 * Автономный считыватель EXIF-метаданных камеры из JPG и RAW (.NEF, .CR2, .ARW, .DNG)
 */
const ExifReader = {
  async extractCameraInfo(file) {
    if (!file) return null;
    try {
      const slice = await file.slice(0, 65536).arrayBuffer();
      const view = new DataView(slice);
      let tiffOffset = -1;

      // Поиск заголовка TIFF (II 0x4949 или MM 0x4D4D) в JPG или напрямую в RAW
      for (let i = 0; i < view.byteLength - 8; i++) {
        const b0 = view.getUint8(i), b1 = view.getUint8(i + 1);
        if ((b0 === 0x49 && b1 === 0x49 && view.getUint16(i + 2, true) === 0x002A) ||
            (b0 === 0x4D && b1 === 0x4D && view.getUint16(i + 2, false) === 0x002A)) {
          tiffOffset = i;
          break;
        }
      }
      if (tiffOffset === -1) return { fileName: file.name, camera: 'Не определена (без EXIF)' };

      const little = view.getUint8(tiffOffset) === 0x49;
      const ifd0Offset = tiffOffset + view.getUint32(tiffOffset + 4, little);
      if (ifd0Offset + 2 > view.byteLength) return { fileName: file.name, camera: 'Не определена' };

      const entries = view.getUint16(ifd0Offset, little);
      let make = '', model = '', software = '';

      const readAscii = (valOffset, count) => {
        const pos = count <= 4 ? valOffset : (tiffOffset + view.getUint32(valOffset, little));
        if (pos < 0 || pos + count > view.byteLength) return '';
        let str = '';
        for (let k = 0; k < count - 1; k++) {
          const ch = view.getUint8(pos + k);
          if (ch >= 32 && ch <= 126) str += String.fromCharCode(ch);
        }
        return str.trim();
      };

      for (let i = 0; i < entries; i++) {
        const entryPos = ifd0Offset + 2 + i * 12;
        if (entryPos + 12 > view.byteLength) break;
        const tag = view.getUint16(entryPos, little);
        const type = view.getUint16(entryPos + 2, little);
        const count = view.getUint32(entryPos + 4, little);
        if (type === 2) {
          if (tag === 0x010F) make = readAscii(entryPos + 8, count);
          if (tag === 0x0110) model = readAscii(entryPos + 8, count);
          if (tag === 0x0131) software = readAscii(entryPos + 8, count);
        }
      }

      const fullCam = [make, model].filter(Boolean).join(' ') || 'Не определена';
      return { fileName: file.name, camera: fullCam, software: software || undefined };
    } catch (e) {
      return { fileName: file.name, camera: 'Ошибка чтения EXIF' };
    }
  }
};
