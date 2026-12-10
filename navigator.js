(function () {
  // ================= 1. АВТОРИЗАЦИЯ ПО LAB_PIN =================
  const pinLock = document.getElementById('pinLock');
  const pinInput = document.getElementById('pinInput');
  const pinBtn = document.getElementById('pinBtn');
  const pinErr = document.getElementById('pinErr');

  if (sessionStorage.getItem('workshop_pin_ok') === '1') pinLock.style.display = 'none';
  function unlock() {
    const expected = typeof LAB_PIN !== 'undefined' ? LAB_PIN : '2012';
    if (pinInput.value.trim() === expected) {
      sessionStorage.setItem('workshop_pin_ok', '1');
      pinLock.style.display = 'none';
    } else {
      pinErr.textContent = 'Неверный PIN-код лаборатории';
    }
  }
  pinBtn.addEventListener('click', unlock);
  pinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });

  // ================= 2. СОСТОЯНИЕ ДВУХ ЭКРАНОВ (КЛИНИКА И ЛАБОРАТОРИЯ) =================
  const engine = new CalibrationEngine();
  const canvas = document.getElementById('mainCanvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Независимая память для двух кадров
  const intraState = { raw: null, corr: null, canvas: null, isRawLinear: false, mode: 'photo', petals: {}, octagons: {}, showRaw: false };
  const labState   = { raw: null, corr: null, canvas: null, isRawLinear: false, petals: {}, showRaw: false };

  let activeTab = 'tabIntra'; // 'tabIntra' | 'tabLab' | 'tabTryOn' | 'tabPassport'
  let activePick = null;
  let toothSample = null, restSample = null;
  let viewScale = 1, panX = 0, panY = 0;

  // Параметры совмещения в 3-й вкладке
  let splitRatio = 0.5, restScale = 1.0, restRot = 0, restOffX = 0, restOffY = 0;

  function setHint(text) { document.getElementById('statusHint').textContent = text; }

  // ================= 3. ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК КОНВЕЙЕРА =================
  document.querySelectorAll('.tab[data-t]').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.pane').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      activeTab = tab.dataset.t;
      document.getElementById(activeTab).classList.add('active');
      activePick = null;

      const cardEl = document.getElementById('mainCanvasCard');
      const titleEl = document.getElementById('canvasTitle');
      const uploadEl = document.getElementById('uploadLabel');

      // Скрываем окно фото на вкладке Паспорт
      cardEl.style.display = activeTab === 'tabPassport' ? 'none' : 'block';

      if (activeTab === 'tabIntra') {
        titleEl.textContent = 'Экран 1: Интраоральное фото (Зубы пациента)';
        uploadEl.style.display = 'inline';
        setHint(intraState.raw ? 'Снимок пациента загружен' : 'Загрузите интраоральный снимок (RAW или JPG)');
      } else if (activeTab === 'tabLab') {
        titleEl.textContent = 'Экран 2: Лабораторное фото (Реставрация)';
        uploadEl.style.display = 'inline';
        setHint(labState.raw ? 'Снимок реставрации загружен' : 'Загрузите лабораторное фото коронки/винира с калибратором');
      } else if (activeTab === 'tabTryOn') {
        titleEl.textContent = 'Экран 3: Совмещение «Зуб ↔ Реставрация»';
        uploadEl.style.display = 'none';
        setHint('Двигайте шторку и ползунки масштаба/сдвига для совмещения коронки с зубом');
      }
      renderActiveScreen();
    });
  });


  // ================= 4. ОТРИСОВКА СЛОТОВ ДЛЯ КЛИНИКИ И ЛАБОРАТОРИИ =================
  function buildSlotList(containerId, stateObj, targetKey) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    const list = engine.profile.petals;

    list.forEach((item, idx) => {
      const div = document.createElement('div');
      div.className = 'slot-item';
      const sample = stateObj.petals[item.role];
      const bg = sample ? `rgb(${sample.r},${sample.g},${sample.b})` : '#EFECE4';

      div.innerHTML = `
        <div class="slot-swatch" id="sw_${targetKey}_${idx}" style="background:${bg}"></div>
        <div>
          <b>${item.label}</b>
          <div style="font-size:10.5px; color:#4A4740;">Паспорт LS372: L*${item.lab.L} a*${item.lab.a} b*${item.lab.b}</div>
        </div>
        <button type="button" class="slot-pick-btn" data-idx="${idx}">🎯 Пипетка</button>
      `;
      container.appendChild(div);
    });

    container.querySelectorAll('.slot-pick-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.slot-pick-btn').forEach(b => b.classList.remove('active-pick'));
        btn.classList.add('active-pick');
        activePick = { target: targetKey, isScan: false, index: parseInt(btn.dataset.idx, 10) };
        setHint('Наведите прицел на безбликовую зону (зелёный контур) и коснитесь');
      });
    });
  }



   // ================= 5. ЗАГРУЗКА ФОТО / RAW В ТЕКУЩИЙ ЭКРАН + EXIF КАМЕРЫ =================
  function imageDataToOffscreen(imgData) {
    const off = document.createElement('canvas');
    off.width = imgData.width;
    off.height = imgData.height;
    off.getContext('2d').putImageData(imgData, 0, 0);
    return off;
  }

  document.getElementById('imageInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const state = activeTab === 'tabLab' ? labState : intraState;

    // Автоматически считываем модель камеры из EXIF метаданных
    state.exif = typeof ExifReader !== 'undefined' ? await ExifReader.extractCameraInfo(file) : { fileName: file.name };

    const applyLoaded = (imgData, w, h, isRawLin) => {
      state.raw = imgData;
      state.corr = null;
      state.canvas = imageDataToOffscreen(imgData);
      state.isRawLinear = isRawLin;
      state.showRaw = false;
      viewScale = 1; panX = 0; panY = 0; updateZoom();
      renderActiveScreen();
      const camInfo = state.exif && state.exif.camera ? ` [${state.exif.camera}]` : '';
      setHint(`✓ Загружено (${w}×${h} px)${camInfo}: ${file.name}`);
    };

    if (typeof RawDecoder !== 'undefined' && RawDecoder.isRawFile(file.name)) {
      setHint(`⏳ Чтение RAW (${file.name})...`);
      try {
        const res = await RawDecoder.decodeFile(file);
        applyLoaded(res.imageData, res.width, res.height, res.isRawLinear);
      } catch (err) { alert('Не удалось прочитать RAW-файл.'); }
    } else {
      const img = new Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = img.width; off.height = img.height;
        const octx = off.getContext('2d');
        octx.drawImage(img, 0, 0);
        applyLoaded(octx.getImageData(0, 0, img.width, img.height), img.width, img.height, false);
      };
      img.src = URL.createObjectURL(file);
    }
    e.target.value = '';
  });


  // ================= 6. ДИФФУЗНЫЙ ЗАМЕР И ЛУПА 10X =================
  function getCurrentState() {
    return activeTab === 'tabLab' ? labState : intraState;
  }

  function sampleDiffusedRgb(imgData, cx, cy, radius = 5) {
    const { width, height, data } = imgData;
    const pixels = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = Math.min(width - 1, Math.max(0, cx + dx));
        const y = Math.min(height - 1, Math.max(0, cy + dy));
        const i = (y * width + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        pixels.push({ r, g, b, luma: 0.2126 * r + 0.7152 * g + 0.0722 * b });
      }
    }
    pixels.sort((a, b) => a.luma - b.luma);
    const start = Math.floor(pixels.length * 0.25), end = Math.ceil(pixels.length * 0.65);
    const clean = pixels.slice(start, Math.max(start + 1, end));
    let r = 0, g = 0, b = 0;
    clean.forEach(p => { r += p.r; g += p.g; b += p.b; });
    return { r: Math.round(r / clean.length), g: Math.round(g / clean.length), b: Math.round(b / clean.length) };
  }

  function getCanvasCoords(e) {
    const wrapRect = canvasWrap.getBoundingClientRect();
    const centerX = wrapRect.left + wrapRect.width / 2 + panX;
    const centerY = wrapRect.top + wrapRect.height / 2 + panY;
    const relX = (e.clientX - centerX) / (canvas.offsetWidth * viewScale) + 0.5;
    const relY = (e.clientY - centerY) / (canvas.offsetHeight * viewScale) + 0.5;
    return {
      x: Math.max(0, Math.min(canvas.width - 1, Math.round(relX * canvas.width))),
      y: Math.max(0, Math.min(canvas.height - 1, Math.round(relY * canvas.height)))
    };
  }

  const loupe = document.createElement('div');
  loupe.style.cssText = 'position:fixed;pointer-events:none;z-index:999;display:none;width:104px;height:104px;border-radius:50%;overflow:hidden;border:3px solid #2E7D32;box-shadow:0 6px 18px rgba(0,0,0,0.45);background:#000;';
  const loupeCanvas = document.createElement('canvas');
  loupeCanvas.width = 104; loupeCanvas.height = 104;
  const loupeCtx = loupeCanvas.getContext('2d');
  loupeCtx.imageSmoothingEnabled = false;
  const loupeTag = document.createElement('div');
  loupeTag.style.cssText = 'position:absolute;bottom:0;width:100%;text-align:center;font-size:10px;font-weight:800;padding:2px 0;color:#fff;background:#2E7D32;';
  loupe.appendChild(loupeCanvas); loupe.appendChild(loupeTag);
  document.body.appendChild(loupe);

  function isGlareAt(imgData, cx, cy, radius = 5) {
    const { width, height, data } = imgData;
    let over = 0, total = 0; const lumas = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = Math.min(width - 1, Math.max(0, cx + dx));
        const y = Math.min(height - 1, Math.max(0, cy + dy));
        const i = (y * width + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        lumas.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
        if (r > 248 && g > 248 && b > 248) over++;
        total++;
      }
    }
    return (over / total > 0.15) || (Math.max(...lumas) - Math.min(...lumas) > 85);
  }

  canvas.addEventListener('mousemove', (e) => {
    const st = getCurrentState();
    if (!st.raw || !activePick) { loupe.style.display = 'none'; return; }
    const { x: cx, y: cy } = getCanvasCoords(e);
    loupe.style.display = 'block';
    loupe.style.left = `${Math.min(window.innerWidth - 120, e.clientX + 16)}px`;
    loupe.style.top = `${Math.max(10, e.clientY - 52)}px`;
    loupeCtx.clearRect(0, 0, 104, 104);
    loupeCtx.drawImage(canvas, cx - 5, cy - 5, 11, 11, 0, 0, 104, 104);
    loupeCtx.strokeStyle = '#FFF'; loupeCtx.strokeRect(47, 47, 10, 10);

    const checkImg = activeTab === 'tabTryOn' ? (ctx.getImageData(0, 0, canvas.width, canvas.height)) : st.raw;
    const glare = isGlareAt(checkImg, cx, cy, 5);
    loupe.style.borderColor = glare ? '#D93838' : '#2E7D32';
    loupeTag.style.background = glare ? '#D93838' : '#2E7D32';
    loupeTag.textContent = glare ? '⚠ БЛИК!' : '✓ БЕЗ БЛИКА';
  });
  canvas.addEventListener('mouseleave', () => { loupe.style.display = 'none'; });

  // ================= 7. КЛИК ПИПЕТКОЙ И КАЛИБРОВКА КЛИНИКИ / ЛАБОРАТОРИИ =================
  canvas.addEventListener('click', (e) => {
    if (!activePick) return;
    const { x, y } = getCanvasCoords(e);

    if (activePick.target === 'tooth' || activePick.target === 'rest') {
      const screenData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const rgb = sampleDiffusedRgb(screenData, x, y, 5);
      const lab = ColorMath.rgbToLab(rgb.r, rgb.g, rgb.b);
      if (activePick.target === 'tooth') {
        toothSample = { rgb, lab };
        document.getElementById('tL').textContent = lab.L.toFixed(1);
        document.getElementById('tA').textContent = lab.a.toFixed(1);
        document.getElementById('tB').textContent = lab.b.toFixed(1);
      } else {
        restSample = { rgb, lab };
        document.getElementById('rL').textContent = lab.L.toFixed(1);
        document.getElementById('rA').textContent = lab.a.toFixed(1);
        document.getElementById('rB').textContent = lab.b.toFixed(1);
      }
      if (toothSample && restSample) {
        const de = ColorMath.deltaE2000(toothSample.lab, restSample.lab);
        document.getElementById('clinicalDeCell').textContent = de.toFixed(2);
        document.getElementById('clinicalDeBadge').textContent = `ΔE₀₀: ${de.toFixed(2)}`;
      }
    } else {
      const st = activePick.target === 'lab' ? labState : intraState;
      if (!st.raw) return;
      const rgb = sampleDiffusedRgb(st.raw, x, y, 5);
      const lab = ColorMath.rgbToLab(rgb.r, rgb.g, rgb.b);
      const css = `rgb(${rgb.r},${rgb.g},${rgb.b})`;
      if (activePick.isScan) {
        st.octagons[activePick.index] = rgb;
      } else {
        st.petals[engine.profile.petals[activePick.index].role] = rgb;
      }
      document.getElementById(`sw_${activePick.target}_${activePick.index}`).style.background = css;
      setHint(`Замерен эталон: L*=${lab.L.toFixed(1)} a*=${lab.a.toFixed(1)} b*=${lab.b.toFixed(1)}`);
    }

    ctx.save(); ctx.strokeStyle = '#D93838'; ctx.lineWidth = Math.max(3, canvas.width / 300);
    ctx.beginPath(); ctx.arc(x, y, Math.max(8, canvas.width / 120), 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    document.querySelectorAll('.slot-pick-btn').forEach(b => b.classList.remove('active-pick'));
    activePick = null; loupe.style.display = 'none';
  });

  function runCalibration(stateObj, statusId, badgeId) {
    if (!stateObj.raw) return alert('Сначала загрузите снимок в этом разделе.');
    engine.isRawLinear = stateObj.isRawLinear;
    const isScan = stateObj.mode === 'scanner';
    let transformFn;

    if (!isScan) {
      if (!stateObj.petals.black || !stateObj.petals.white || !stateObj.petals.gray) {
        return alert('Укажите пипеткой 3 эталона: Чёрный, Белый и Серый.');
      }
      engine.calibratePhotoFromPetals(stateObj.petals);
      transformFn = (r, g, b) => engine.applyPhotoCalibrationToPixel(r, g, b);
    } else {
      const arr = [0, 1, 2, 3, 4].map(i => stateObj.octagons[i]);
      if (arr.some(v => !v)) return alert('Укажите пипеткой все 5 октагонов Ø7 мм.');
      engine.calibrateScannerFromOctagons(arr);
      transformFn = (r, g, b) => engine.applyScannerCalibrationToPixel(r, g, b);
    }

    const { width, height, data } = stateObj.raw;
    const out = new ImageData(width, height);
    for (let i = 0; i < data.length; i += 4) {
      const res = transformFn(data[i], data[i + 1], data[i + 2]);
      out.data[i] = res.r; out.data[i + 1] = res.g; out.data[i + 2] = res.b; out.data[i + 3] = 255;
    }
    stateObj.corr = out;
    stateObj.canvas = imageDataToOffscreen(out);
    stateObj.showRaw = false;
    document.getElementById(statusId).textContent = '✓ Откалибровано по D50';
    document.getElementById(badgeId).textContent = 'Откалиброван ✓';
    renderActiveScreen();
  }

  document.getElementById('applyIntraBtn').addEventListener('click', () => runCalibration(intraState, 'intraStatus', 'intraDoneBadge'));
  document.getElementById('applyLabBtn').addEventListener('click', () => runCalibration(labState, 'labStatus', 'labDoneBadge'));

       // ================= 8. ЭКРАН СОВМЕЩЕНИЯ, REFERENCE SHADE 1-9, ПАСПОРТ И ПЕЧАТЬ А4 =================
  function renderActiveScreen() {
    if (activeTab === 'tabTryOn') {
      const baseC = intraState.canvas || (intraState.raw ? imageDataToOffscreen(intraState.raw) : null);
      const restC = labState.canvas || (labState.raw ? imageDataToOffscreen(labState.raw) : null);
      if (!baseC) { ctx.clearRect(0, 0, canvas.width, canvas.height); return; }

      canvas.width = baseC.width;
      canvas.height = baseC.height;
      const sx = Math.floor(canvas.width * splitRatio);

      ctx.fillStyle = '#141414';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (restC) {
        ctx.save();
        ctx.beginPath(); ctx.rect(sx, 0, canvas.width - sx, canvas.height); ctx.clip();
        ctx.translate(canvas.width / 2 + restOffX * (canvas.width / 500), canvas.height / 2 + restOffY * (canvas.height / 500));
        ctx.rotate((restRot * Math.PI) / 180);
        const fitScale = (canvas.width / restC.width) * restScale;
        ctx.scale(fitScale, fitScale);
        ctx.drawImage(restC, -restC.width / 2, -restC.height / 2);
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, sx, canvas.height); ctx.clip();
      ctx.drawImage(baseC, 0, 0);
      ctx.restore();

      ctx.strokeStyle = '#2E7D32'; ctx.lineWidth = Math.max(3, canvas.width / 300);
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, canvas.height); ctx.stroke();
      return;
    }

    const st = getCurrentState();
    const imgToShow = st.showRaw ? st.raw : (st.corr || st.raw);
    if (!imgToShow) { ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
    canvas.width = imgToShow.width;
    canvas.height = imgToShow.height;
    ctx.putImageData(imgToShow, 0, 0);
  }

  document.getElementById('splitSlider').addEventListener('input', (e) => { splitRatio = parseInt(e.target.value, 10) / 100; document.getElementById('splitPct').textContent = `${e.target.value}%`; renderActiveScreen(); });
  document.getElementById('restScaleSlider').addEventListener('input', (e) => { restScale = parseInt(e.target.value, 10) / 100; document.getElementById('restScalePct').textContent = `${e.target.value}%`; renderActiveScreen(); });
  document.getElementById('restRotSlider').addEventListener('input', (e) => { restRot = parseInt(e.target.value, 10); document.getElementById('restRotDeg').textContent = `${restRot}°`; renderActiveScreen(); });
  document.getElementById('restOffXSlider').addEventListener('input', (e) => { restOffX = parseInt(e.target.value, 10); renderActiveScreen(); });
  document.getElementById('restOffYSlider').addEventListener('input', (e) => { restOffY = parseInt(e.target.value, 10); renderActiveScreen(); });

  document.getElementById('pickToothBtn').addEventListener('click', () => { activePick = { target: 'tooth' }; setHint('Коснитесь участка зуба слева от шторки'); });
  document.getElementById('pickRestBtn').addEventListener('click', () => { activePick = { target: 'rest' }; setHint('Коснитесь участка реставрации справа от шторки'); });

  const canvasWrap = document.getElementById('canvasWrap');
  let isPanning = false, wasDragged = false, startX = 0, startY = 0, pinchDist = 0;
  function updateZoom() {
    if (viewScale <= 1) { panX = 0; panY = 0; canvasWrap.classList.remove('can-pan'); }
    else { canvasWrap.classList.add('can-pan'); }
    canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${viewScale})`;
    document.getElementById('zoomLabel').textContent = `${Math.round(viewScale * 100)}%`;
  }
  canvasWrap.addEventListener('wheel', (e) => { e.preventDefault(); viewScale = Math.min(8, Math.max(1, viewScale * (e.deltaY < 0 ? 1.2 : 0.85))); updateZoom(); }, { passive: false });
  canvasWrap.addEventListener('mousedown', (e) => { if (e.target.tagName !== 'BUTTON') { isPanning = true; wasDragged = false; startX = e.clientX - panX; startY = e.clientY - panY; } });
  window.addEventListener('mousemove', (e) => {
    if (!isPanning) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if (Math.abs(dx - panX) > 4 || Math.abs(dy - panY) > 4) wasDragged = true;
    if (viewScale > 1) { panX = dx; panY = dy; updateZoom(); }
  });
  window.addEventListener('mouseup', () => { isPanning = false; });

  canvasWrap.addEventListener('touchstart', (e) => {
    if (e.target.tagName === 'BUTTON') return;
    if (e.touches.length === 1) {
      isPanning = true; wasDragged = false;
      startX = e.touches[0].clientX - panX; startY = e.touches[0].clientY - panY;
    } else if (e.touches.length === 2) {
      isPanning = false;
      pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    }
  }, { passive: true });
  canvasWrap.addEventListener('touchmove', (e) => {
    if (e.touches.length === 1 && isPanning && viewScale > 1) {
      e.preventDefault();
      const dx = e.touches[0].clientX - startX, dy = e.touches[0].clientY - startY;
      if (Math.abs(dx - panX) > 4 || Math.abs(dy - panY) > 4) wasDragged = true;
      panX = dx; panY = dy; updateZoom();
    } else if (e.touches.length === 2 && pinchDist > 0) {
      e.preventDefault();
      const newDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      viewScale = Math.min(8, Math.max(1, viewScale * (newDist / pinchDist)));
      pinchDist = newDist; updateZoom();
    }
  }, { passive: false });
  canvasWrap.addEventListener('touchend', () => { isPanning = false; pinchDist = 0; });
  canvas.addEventListener('click', (e) => { if (wasDragged) { e.stopImmediatePropagation(); wasDragged = false; } }, true);

  document.getElementById('zoomInBtn').addEventListener('click', () => { viewScale = Math.min(8, viewScale * 1.3); updateZoom(); });
  document.getElementById('zoomOutBtn').addEventListener('click', () => { viewScale = Math.max(1, viewScale * 0.77); updateZoom(); });
  document.getElementById('zoomResetBtn').addEventListener('click', () => { viewScale = 1; panX = 0; panY = 0; updateZoom(); });
  document.getElementById('toggleRawCorrBtn').addEventListener('click', () => { const st = getCurrentState(); st.showRaw = !st.showRaw; renderActiveScreen(); });

  document.getElementById('downloadPhotoBtn').addEventListener('click', () => {
    if (!canvas.width || !canvas.height) return alert('Сначала загрузите снимок.');
    const prefix = activeTab === 'tabLab' ? 'lab-restoration' : activeTab === 'tabTryOn' ? 'tryon-compare' : 'clinic-patient';
    const a = document.createElement('a'); a.href = canvas.toDataURL('image/jpeg', 0.95); a.download = `workshop-${prefix}-${Date.now()}.jpg`; a.click();
  });
  function populateRefShadeSelect() {
    const sel = document.getElementById('refShadeSelect');
    if (!sel) return;
    const shades = engine.profile.referenceShades || [];
    sel.innerHTML = '<option value="">— Не выбран —</option>' + shades.map(s => `<option value="${s.id}">${s.label} (L*${s.lab.L} a*${s.lab.a} b*${s.lab.b})</option>`).join('');
  }

  function renderPassportEditor() {
    const wrap = document.getElementById('passportEditor'); wrap.innerHTML = '';
    const build = (title, arr, key) => {
      if (!arr) return;
      const h = document.createElement('div'); h.className = 'lbl'; h.style.marginTop = '8px'; h.textContent = title; wrap.appendChild(h);
      arr.forEach((it, idx) => {
        const r = document.createElement('div'); r.className = 'slot-item';
        r.innerHTML = `<span>${it.label}</span><input type="number" step="0.1" value="${it.lab.L}" data-g="${key}" data-i="${idx}" data-ax="L"><input type="number" step="0.1" value="${it.lab.a}" data-g="${key}" data-i="${idx}" data-ax="a"><input type="number" step="0.1" value="${it.lab.b}" data-g="${key}" data-i="${idx}" data-ax="b">`;
        wrap.appendChild(r);
      });
    };
    build('3 базовых эталона (Фото)', engine.profile.petals, 'petals');
    build('5 октагонов Ø7 мм (3D-сканер)', engine.profile.octagons, 'octagons');
    build('9 культевых эталонов (Reference Shade 1–9)', engine.profile.referenceShades, 'referenceShades');
    wrap.querySelectorAll('input').forEach(inp => inp.addEventListener('change', (e) => {
      engine.profile[e.target.dataset.g][e.target.dataset.i].lab[e.target.dataset.ax] = parseFloat(e.target.value) || 0;
      buildSlotList('intraSlotsContainer', intraState, 'intra'); buildSlotList('labSlotsContainer', labState, 'lab'); populateRefShadeSelect();
    }));
  }

  document.getElementById('savePassportBtn').addEventListener('click', () => { localStorage.setItem('chromatic_nav_profile_v5', JSON.stringify(engine.profile)); document.getElementById('passportStatus').textContent = '✓ Паспорт LS372 сохранён'; });
  document.getElementById('resetPassportBtn').addEventListener('click', () => { localStorage.removeItem('chromatic_nav_profile_v5'); engine.profile = engine.getDefaultProfile(); renderPassportEditor(); buildSlotList('intraSlotsContainer', intraState, 'intra'); buildSlotList('labSlotsContainer', labState, 'lab'); populateRefShadeSelect(); });

  document.getElementById('exportPassportFileBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(engine.profile, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `workshop-passport-LS372-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  });

  document.getElementById('importPassportFileInp').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed.petals || !parsed.octagons) throw new Error('Неверный формат файла паспорта');
      engine.profile = parsed;
      localStorage.setItem('chromatic_nav_profile_v5', JSON.stringify(engine.profile));
      renderPassportEditor(); buildSlotList('intraSlotsContainer', intraState, 'intra'); buildSlotList('labSlotsContainer', labState, 'lab'); populateRefShadeSelect();
      document.getElementById('passportStatus').textContent = '✓ Паспорт LS372 импортирован и применён';
    } catch (err) { alert('Ошибка импорта паспорта: ' + err.message); }
    e.target.value = '';
  });

  document.getElementById('exportPatentJsonBtn').addEventListener('click', () => {
    const selId = document.getElementById('refShadeSelect').value;
    const refShade = (engine.profile.referenceShades || []).find(s => s.id === selId) || null;
    const clinicName = document.getElementById('cDoc').value || localStorage.getItem('chromatic_last_clinic') || 'Не указана';
    const scannerModel = localStorage.getItem('chromatic_scanner_last_model') || 'Не указан';
    const deVal = (toothSample && restSample) ? Number(ColorMath.deltaE2000(toothSample.lab, restSample.lab).toFixed(3)) : null;

    const report = {
      protocolTitle: 'Dt. Arshak Petrosyan WORKSHOP — Метрологический протокол испытаний (D50 / CIEDE2000)',
      timestamp: new Date().toISOString(),
      clinic: clinicName,
      patient: document.getElementById('cPat').value || 'Не указан',
      equipment: {
        clinicCamera: intraState.exif || 'Не загружено',
        labCamera: labState.exif || 'Не загружено',
        intraoralScanner3D: scannerModel,
        referenceColorimeter: 'Linshang LS372 (апертура 4 мм, D50/2°)'
      },
      deviceGeometrySpec: engine.profile.geometrySpec,
      calibrationPassportLS372: engine.profile,
      referenceShadeSelected: refShade,
      measurements: {
        toothLab: toothSample ? toothSample.lab : null,
        restorationLab: restSample ? restSample.lab : null,
        deltaE2000: deVal
      }
    };

    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `patent-protocol-${Date.now()}.json`; a.click();
  });

  document.getElementById('printColorMapBtn').addEventListener('click', () => {
    const deVal = (toothSample && restSample) ? ColorMath.deltaE2000(toothSample.lab, restSample.lab).toFixed(2) : '—';
    const doc = document.getElementById('cDoc').value || '—', pat = document.getElementById('cPat').value || '—', note = document.getElementById('cNote').value || '—';
    const selId = document.getElementById('refShadeSelect').value;
    const refShade = (engine.profile.referenceShades || []).find(s => s.id === selId);
    const refText = refShade ? `${refShade.label} (L*${refShade.lab.L} a*${refShade.lab.a} b*${refShade.lab.b})` : 'Не выбран';
    const imgUrl = canvas.toDataURL('image/jpeg', 0.92);
    const pa = document.getElementById('printArea');
    pa.innerHTML = `<div class="a4-hdr"><div><div style="font-family:Impact,sans-serif;font-size:18pt;">Dt. Arshak Petrosyan WORKSHOP</div><div><b>КАРТА ЦВЕТА И СОВМЕЩЕНИЯ (D50 / CIEDE2000)</b></div></div><div style="text-align:right;font-size:9.5pt;">Дата: ${new Date().toLocaleDateString('ru-RU')}<br>Врач: <b>${doc}</b><br>Пациент: <b>${pat}</b></div></div><div style="display:flex;gap:14px;margin:10px 0;"><img src="${imgUrl}" style="max-width:68%;max-height:360px;border:1px solid #000;"><div id="printQrBox" style="padding:6px;border:1px solid #000;"></div></div><table class="a4-tbl"><thead><tr><th>Объект</th><th>L*</th><th>a*</th><th>b*</th><th>ΔE₀₀</th></tr></thead><tbody><tr><td>Зубы пациента</td><td>${toothSample ? toothSample.lab.L.toFixed(2) : '—'}</td><td>${toothSample ? toothSample.lab.a.toFixed(2) : '—'}</td><td>${toothSample ? toothSample.lab.b.toFixed(2) : '—'}</td><td rowspan="2" style="text-align:center;font-weight:700;">${deVal}</td></tr><tr><td>Реставрация</td><td>${restSample ? restSample.lab.L.toFixed(2) : '—'}</td><td>${restSample ? restSample.lab.a.toFixed(2) : '—'}</td><td>${restSample ? restSample.lab.b.toFixed(2) : '—'}</td></tr></tbody></table><div style="margin-top:6px;"><b>Культевой эталон:</b> ${refText}</div><div style="margin-top:6px;"><b>Примечание:</b> ${note}</div><div class="a4-sign"><div>Врач: _______________</div><div>Техник: _______________</div></div>`;
    if (typeof QRCode !== 'undefined') new QRCode(document.getElementById('printQrBox'), { text: JSON.stringify({ pat, doc, de: deVal, refShade: refShade ? refShade.label : null }), width: 105, height: 105 });
    setTimeout(() => window.print(), 250);
  });

  buildSlotList('intraSlotsContainer', intraState, 'intra');
  buildSlotList('labSlotsContainer', labState, 'lab');
  populateRefShadeSelect();
  renderPassportEditor();
})();
