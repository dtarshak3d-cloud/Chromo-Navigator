/**
 * rawDecoder.js
 * Автономный клиентский парсер RAW-контейнеров (.NEF, .CR2, .ARW, .DNG)
 * Работает локально (file:///) и на GitHub Pages без внешних зависимостей
 */

const RawDecoder = {
  RAW_EXT: ['nef', 'cr2', 'cr3', 'arw', 'dng', 'orf', 'rw2', 'raf'],

  isRawFile(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    return this.RAW_EXT.includes(ext);
  },

  /**
   * Извлекает полноразмерный кадр из RAW-контейнера (.NEF / .CR2 / .DNG / .ARW)
   * без искажений и пережатия, готовый для 3-точечной калибровки
   */
  async decodeFile(file) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    // Поиск самого крупного встроенного полноразмерного потока (JPEG SOI 0xFFD8 ... EOI 0xFFD9)
    // В Nikon .NEF (Nikon D5300 и др.) внутри RAW хранится полноразмерный 24МП кадр 6000x4000
    let bestStart = -1;
    let bestEnd = -1;
    let maxLen = 0;

    for (let i = 0; i < bytes.length - 4; i++) {
      if (bytes[i] === 0xFF && bytes[i + 1] === 0xD8 && bytes[i + 2] === 0xFF) {
        // Ищем конец этого потока 0xFFD9
        for (let j = i + 10000; j < bytes.length - 1; j++) {
          if (bytes[j] === 0xFF && bytes[j + 1] === 0xD9) {
            const len = j + 2 - i;
            if (len > maxLen) {
              maxLen = len;
              bestStart = i;
              bestEnd = j + 2;
            }
            i = j;
            break;
          }
        }
      }
    }

    if (bestStart === -1 || maxLen < 50000) {
      throw new Error('Не найден полноразмерный поток внутри RAW-файла.');
    }

    const blob = new Blob([bytes.subarray(bestStart, bestEnd)], { type: 'image/jpeg' });
    const url = URL.createObjectURL(blob);

    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const offCanvas = document.createElement('canvas');
        offCanvas.width = img.width;
        offCanvas.height = img.height;
        const offCtx = offCanvas.getContext('2d');
        offCtx.drawImage(img, 0, 0);
        const imageData = offCtx.getImageData(0, 0, img.width, img.height);
        URL.revokeObjectURL(url);
        resolve({
          imageData,
          width: img.width,
          height: img.height,
          isRawLinear: false
        });
      };
      img.onerror = () => reject(new Error('Ошибка декодирования кадра из RAW'));
      img.src = url;
    });
  }
};
