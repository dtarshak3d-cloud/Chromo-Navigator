/**
 * scanner3dController.js
 * Индивидуальное хранение матриц 3x3 по связке [Клиника + Модель 3D-сканера] и подсветка активного режима
 */
(function () {
  const engine3d = new CalibrationEngine();
  const sCanvas = document.getElementById('scan3dCanvas');
  const sHint = document.getElementById('scan3dHint');
  const sInfo = document.getElementById('scan3dInfo');
  const sStatus = document.getElementById('scan3dStatus');
  const clinicInp = document.getElementById('scannerClinicInp');
  const modelInp = document.getElementById('scannerModelInp');
  const matrixBadge = document.getElementById('matrixBadge');
  const slotsBox = document.getElementById('scan3dSlotsContainer');

  const calibBtnLabel = document.getElementById('scanCalibInput').parentElement;
  const jawBtnLabel = document.getElementById('scanJawInput').parentElement;

  function updateModeButtons(mode) {
    const activeStyle = 'margin-top:0; text-align:center; cursor:pointer; display:block; background:#E8F5E9 !important; border:2px solid #2E7D32 !important; color:#1B5E20 !important; font-weight:800;';
    const idleStyle   = 'margin-top:0; text-align:center; cursor:pointer; display:block; background:#FAF7F0 !important; border:1px solid #BDB8AC !important; color:#4A4740 !important; font-weight:600;';
    calibBtnLabel.style.cssText = mode === 'calib' ? activeStyle : idleStyle;
    jawBtnLabel.style.cssText   = mode === 'jaw'   ? activeStyle : idleStyle;
  }

  function updateClinicsDatalist() {
    const list = JSON.parse(localStorage.getItem('chromatic_clinics_list_v1') || '[]');
    const dl = document.getElementById('clinicsHistoryList');
    if (dl) dl.innerHTML = list.map(c => `<option value="${c}">`).join('');
  }

  function getScannerStorageKey() {
    const clinic = (clinicInp.value.trim() || 'base_clinic').toLowerCase().replace(/\s+/g, '_');
    const model = (modelInp.value.trim() || 'default_scanner').toLowerCase().replace(/\s+/g, '_');
    return `chromatic_matrix_${clinic}__${model}`;
  }

  function loadMatrixForCurrentPair() {
    const saved = localStorage.getItem(getScannerStorageKey());
    if (saved) {
      engine3d.scannerMatrix = JSON.parse(saved);
      matrixBadge.textContent = 'Матрица: готова ✓';
      matrixBadge.style.color = '#2E7D32';
    } else {
      engine3d.scannerMatrix = null;
      matrixBadge.textContent = 'Матрица: не задана';
      matrixBadge.style.color = '#D93838';
    }
  }

  clinicInp.value = localStorage.getItem('chromatic_last_clinic') || '';
  modelInp.value = localStorage.getItem('chromatic_scanner_last_model') || '';
  updateClinicsDatalist();
  loadMatrixForCurrentPair();

  const onPairChange = () => {
    localStorage.setItem('chromatic_last_clinic', clinicInp.value.trim());
    localStorage.setItem('chromatic_scanner_last_model', modelInp.value.trim());
    loadMatrixForCurrentPair();
    if (loadedType === 'jaw') render3dSlots();
  };
  clinicInp.addEventListener('input', onPairChange);
  modelInp.addEventListener('input', onPairChange);

  let currentMesh = null, vIdxMap = null, loadedType = 'calib';
  let rotX = 0.3, rotY = 0.0, zoom3d = 1.0;
  let isDrag = false, prevX = 0, prevY = 0, moved = false;
  let activeOctIdx = null;
  const sampledOcts = {};

  updateModeButtons('calib');

  document.querySelectorAll('.tab[data-t]').forEach(tab => {
    tab.addEventListener('click', () => {
      if (tab.dataset.t === 'tab3D') document.getElementById('mainCanvasCard').style.display = 'none';
    });
  });

  function render3dSlots() {
    if (loadedType === 'jaw') {
      activeOctIdx = null;
      slotsBox.innerHTML = engine3d.scannerMatrix
        ? '<div style="background:#E8F5E9; border:1.5px solid #2E7D32; color:#1B5E20; padding:8px 10px; border-radius:4px; font-size:12px; font-weight:700;">✓ Автоматический режим: пипетка не требуется. Нажмите «✓ Откалибровать 3D-скан».</div>'
        : '<div style="background:#FFEBEE; border:1.5px solid #D93838; color:#B71C1C; padding:8px 10px; border-radius:4px; font-size:12px; font-weight:700;">⚠ Для этой клиники и сканера ещё нет матрицы. Сначала загрузите «1. Скан калибратора».</div>';
      return;
    }

    slotsBox.innerHTML = '';
    engine3d.profile.octagons.forEach((oct, idx) => {
      const div = document.createElement('div');
      div.className = 'slot-item';
      div.style.cssText = 'display:grid; grid-template-columns:22px 1fr 86px; gap:8px; align-items:center; background:#FFF; border:1px solid #BDB8AC; padding:6px 8px; margin-bottom:5px; border-radius:3px; font-size:12px;';
      const col = sampledOcts[idx] ? `rgb(${sampledOcts[idx].r},${sampledOcts[idx].g},${sampledOcts[idx].b})` : '#EFECE4';
      div.innerHTML = `<div class="slot-swatch" style="background:${col}"></div><div><b>${oct.label}</b><div style="font-size:10.5px; color:#4A4740;">LS372: L*${oct.lab.L} a*${oct.lab.a} b*${oct.lab.b}</div></div><button type="button" class="slot-pick-btn" data-oct="${idx}">🎯 Пипетка</button>`;
      slotsBox.appendChild(div);
    });
    slotsBox.querySelectorAll('.slot-pick-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        slotsBox.querySelectorAll('.slot-pick-btn').forEach(b => b.classList.remove('active-pick'));
        btn.classList.add('active-pick');
        activeOctIdx = parseInt(btn.dataset.oct, 10);
        sHint.textContent = `Кликните на Октагон #${activeOctIdx + 1} на скане калибратора`;
      });
    });
  }
   function redraw3D() { if (currentMesh) vIdxMap = Scanner3D.renderMeshToCanvas(sCanvas, currentMesh, rotX, rotY, zoom3d); }

  async function loadMeshFile(file, type) {
    if (!file) return;
    loadedType = type;
    updateModeButtons(type);
    render3dSlots();
    sHint.textContent = `⏳ Загрузка (${file.name})...`;
    try {
      const ext = file.name.split('.').pop().toLowerCase();
      currentMesh = ext === 'ply' ? await Scanner3D.parsePLY(file) : await Scanner3D.parseOBJ(file);
      Scanner3D.normalizeMesh(currentMesh);
      rotX = 0.3; rotY = 0; zoom3d = 1.0; redraw3D();
      sInfo.textContent = `${file.name} (${currentMesh.vertexCount.toLocaleString()} точек)`;
      sHint.textContent = type === 'calib'
        ? 'Скан калибратора: снимите 5 октагонов пипеткой'
        : 'Внутриротовой скан загружен: нажмите «✓ Откалибровать 3D-скан»';
    } catch (err) { alert('Ошибка чтения 3D-скана: ' + err.message); }
  }

  document.getElementById('scanCalibInput').addEventListener('change', (e) => { loadMeshFile(e.target.files[0], 'calib'); e.target.value = ''; });
  document.getElementById('scanJawInput').addEventListener('change', (e) => { loadMeshFile(e.target.files[0], 'jaw'); e.target.value = ''; });

  let pinch3d = 0;
  sCanvas.addEventListener('mousedown', (e) => { isDrag = true; moved = false; prevX = e.clientX; prevY = e.clientY; });
  window.addEventListener('mousemove', (e) => {
    if (!isDrag || !currentMesh) return;
    const dx = e.clientX - prevX, dy = e.clientY - prevY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    rotY += dx * 0.012; rotX += dy * 0.012; prevX = e.clientX; prevY = e.clientY; redraw3D();
  });
  window.addEventListener('mouseup', () => { isDrag = false; });
  sCanvas.addEventListener('wheel', (e) => { if (!currentMesh) return; e.preventDefault(); zoom3d = Math.min(5, Math.max(0.4, zoom3d * (e.deltaY < 0 ? 1.15 : 0.87))); redraw3D(); }, { passive: false });

  sCanvas.addEventListener('touchstart', (e) => {
    if (!currentMesh) return;
    if (e.touches.length === 1) { isDrag = true; moved = false; prevX = e.touches[0].clientX; prevY = e.touches[0].clientY; }
    else if (e.touches.length === 2) { isDrag = false; pinch3d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }
  }, { passive: true });
  sCanvas.addEventListener('touchmove', (e) => {
    if (!currentMesh) return;
    if (e.touches.length === 1 && isDrag) {
      e.preventDefault();
      const dx = e.touches[0].clientX - prevX, dy = e.touches[0].clientY - prevY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      rotY += dx * 0.014; rotX += dy * 0.014; prevX = e.touches[0].clientX; prevY = e.touches[0].clientY; redraw3D();
    } else if (e.touches.length === 2 && pinch3d > 0) {
      e.preventDefault();
      const newDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      zoom3d = Math.min(5, Math.max(0.4, zoom3d * (newDist / pinch3d)));
      pinch3d = newDist; redraw3D();
    }
  }, { passive: false });
  sCanvas.addEventListener('touchend', () => { isDrag = false; pinch3d = 0; });
  document.getElementById('scan3dResetBtn').addEventListener('click', () => { rotX = 0.3; rotY = 0; zoom3d = 1.0; redraw3D(); });

  sCanvas.addEventListener('click', (e) => {
    if (moved || activeOctIdx === null || !currentMesh || !vIdxMap || loadedType !== 'calib') return;
    const rect = sCanvas.getBoundingClientRect();
    const sx = Math.floor(((e.clientX - rect.left) / rect.width) * sCanvas.width);
    const sy = Math.floor(((e.clientY - rect.top) / rect.height) * sCanvas.height);
    const vIdx = vIdxMap[sy * sCanvas.width + sx];
    if (vIdx < 0) return alert('Клик мимо 3D-модели.');
    const rgb = { r: currentMesh.origColors[vIdx * 3], g: currentMesh.origColors[vIdx * 3 + 1], b: currentMesh.origColors[vIdx * 3 + 2] };
    sampledOcts[activeOctIdx] = rgb;
    const lab = ColorMath.rgbToLab(rgb.r, rgb.g, rgb.b);
    sHint.textContent = `✓ Октагон #${activeOctIdx + 1}: L*=${lab.L.toFixed(1)} a*=${lab.a.toFixed(1)} b*=${lab.b.toFixed(1)}`;
    activeOctIdx = null; render3dSlots();
  });

  document.getElementById('apply3dCalibBtn').addEventListener('click', () => {
    if (!currentMesh) return alert('Сначала загрузите 3D-скан.');
    const cName = clinicInp.value.trim() || 'Общая клиника';
    const mName = modelInp.value.trim() || '3D-сканер';
    if (loadedType === 'calib') {
      const arr = [0, 1, 2, 3, 4].map(i => sampledOcts[i]);
      if (arr.some(v => !v)) return alert('Снимите замеры со всех 5 октагонов Ø7 мм.');
      const saved = localStorage.getItem('chromatic_nav_profile_v5') || localStorage.getItem('chromatic_nav_profile_v4');
      if (saved) engine3d.profile = JSON.parse(saved);
      engine3d.calibrateScannerFromOctagons(arr);
      localStorage.setItem(getScannerStorageKey(), JSON.stringify(engine3d.scannerMatrix));

      const clinics = JSON.parse(localStorage.getItem('chromatic_clinics_list_v1') || '[]');
      if (clinicInp.value.trim() && !clinics.includes(clinicInp.value.trim())) {
        clinics.push(clinicInp.value.trim());
        localStorage.setItem('chromatic_clinics_list_v1', JSON.stringify(clinics));
        updateClinicsDatalist();
      }
      matrixBadge.textContent = 'Матрица: готова ✓';
      matrixBadge.style.color = '#2E7D32';
    } else if (!engine3d.scannerMatrix) {
      return alert(`Для связки [${cName} / ${mName}] ещё не создана матрица. Сначала загрузите «1. Скан калибратора».`);
    }

    for (let i = 0; i < currentMesh.vertexCount; i++) {
      const res = engine3d.applyScannerCalibrationToPixel(currentMesh.origColors[i * 3], currentMesh.origColors[i * 3 + 1], currentMesh.origColors[i * 3 + 2]);
      currentMesh.colors[i * 3] = res.r; currentMesh.colors[i * 3 + 1] = res.g; currentMesh.colors[i * 3 + 2] = res.b;
    }
    redraw3D();
    sStatus.textContent = loadedType === 'calib'
      ? `✓ Матрица для [${cName} / ${mName}] сохранена!`
      : `✓ Внутриротовой скан [${cName} / ${mName}] откалиброван по D50`;
  });

  document.getElementById('export3dPlyBtn').addEventListener('click', () => {
    if (!currentMesh) return alert('Нет загруженного 3D-скана.');
    const blob = Scanner3D.exportCalibratedPLY(currentMesh);
    const slug = `${clinicInp.value.trim() || 'clinic'}-${modelInp.value.trim() || 'scan'}`.replace(/\s+/g, '-');
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `calibrated-${slug}-D50-${Date.now()}.ply`; a.click();
  });

  document.getElementById('exportScannersDbBtn').addEventListener('click', () => {
    const matrices = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('chromatic_matrix_')) matrices[k] = JSON.parse(localStorage.getItem(k));
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      clinics: JSON.parse(localStorage.getItem('chromatic_clinics_list_v1') || '[]'),
      matrices,
      passport: JSON.parse(localStorage.getItem('chromatic_nav_profile_v5') || localStorage.getItem('chromatic_nav_profile_v4') || 'null')
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `workshop-scanners-db-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  });

  document.getElementById('importScannersDbInp').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.clinics) localStorage.setItem('chromatic_clinics_list_v1', JSON.stringify(data.clinics));
      if (data.matrices) Object.entries(data.matrices).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
      if (data.passport) localStorage.setItem('chromatic_nav_profile_v5', JSON.stringify(data.passport));
      updateClinicsDatalist(); loadMatrixForCurrentPair();
      sStatus.textContent = `✓ Загружено профилей сканеров: ${Object.keys(data.matrices || {}).length}`;
    } catch (err) { alert('Ошибка чтения файла базы сканеров.'); }
    e.target.value = '';
  });

  render3dSlots();
})();

