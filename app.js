const $ = selector => document.querySelector(selector);
const fileInput = $('#file-input');
const dropZone = $('#drop-zone');
const preview = $('#preview');
const emptyState = $('#empty-state');
const fileInfo = $('#file-info');
const form = $('#settings');
const canvas = $('#canvas');
const ctx = canvas.getContext('2d', { alpha: true });
const canvasShell = $('.canvas-shell');
const canvasEmpty = $('#canvas-empty');
const statusText = $('#status');
const progress = $('#progress');
const progressText = $('#progress-text');
const convertButton = $('#convert');
const playButton = $('#play');
const pauseButton = $('#pause');
const restartButton = $('#restart');
const downloadButton = $('#download');
const MAX_FILE_SIZE = 15 * 1024 * 1024;
let sourceImage = null, sourceName = 'character', cells = [], animationOrder = [];
let cursor = 0, frameId = 0, lastFrame = 0, resultReady = false, paused = false, drawing = false;

function setStatus(message) { statusText.textContent = message; }
function setProgress(value) {
  const safe = Math.max(0, Math.min(100, Math.round(value)));
  progress.value = safe; progress.textContent = `${safe}%`; progressText.textContent = `${safe}%`;
}
function resetResult() {
  cancelAnimationFrame(frameId); ctx.clearRect(0, 0, canvas.width, canvas.height);
  cells = []; animationOrder = []; cursor = 0; resultReady = false; paused = false;
  canvasEmpty.hidden = false; canvasShell.classList.remove('editable'); setProgress(0);
  [playButton, pauseButton, restartButton, downloadButton].forEach(button => button.disabled = true);
}
function loadFile(file) {
  const accepted = ['image/png', 'image/jpeg', 'image/webp'];
  if (!file || !accepted.includes(file.type)) return setStatus('PNG, JPG 또는 WEBP 이미지를 선택해주세요.');
  if (file.size > MAX_FILE_SIZE) return setStatus('파일 크기는 15MB 이하여야 합니다.');
  const url = URL.createObjectURL(file), image = new Image();
  image.onload = () => {
    if (preview.src.startsWith('blob:')) URL.revokeObjectURL(preview.src);
    sourceImage = image; sourceName = file.name.replace(/\.[^.]+$/, '');
    preview.src = url; preview.hidden = false; emptyState.hidden = true;
    fileInfo.textContent = `${file.name} · ${image.naturalWidth} × ${image.naturalHeight} · ${(file.size / 1024 / 1024).toFixed(2)}MB`;
    convertButton.disabled = false; resetResult(); setStatus('이미지가 준비되었습니다. 캐릭터 처리 옵션을 설정하세요.');
  };
  image.onerror = () => { URL.revokeObjectURL(url); setStatus('이미지를 읽을 수 없습니다.'); };
  image.src = url;
}
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInput.click(); } });
fileInput.addEventListener('change', () => loadFile(fileInput.files[0]));
['dragenter', 'dragover'].forEach(type => dropZone.addEventListener(type, event => { event.preventDefault(); dropZone.classList.add('dragging'); }));
['dragleave', 'drop'].forEach(type => dropZone.addEventListener(type, event => { event.preventDefault(); dropZone.classList.remove('dragging'); }));
dropZone.addEventListener('drop', event => loadFile(event.dataTransfer.files[0]));
$('#crop-zoom').addEventListener('input', event => $('#crop-zoom-output').value = `${event.target.value}%`);
$('#bg-tolerance').addEventListener('input', event => $('#bg-output').value = event.target.value);

function getCropRect() {
  const imageWidth = sourceImage.naturalWidth, imageHeight = sourceImage.naturalHeight, mode = $('#crop-mode').value;
  let width = imageWidth, height = imageHeight;
  if (mode === 'square') width = height = Math.min(imageWidth, imageHeight);
  if (mode === 'portrait') { if (imageWidth / imageHeight > .75) width = imageHeight * .75; else height = imageWidth / .75; }
  const zoom = Number($('#crop-zoom').value) / 100; width /= zoom; height /= zoom;
  return { x: (imageWidth - width) / 2, y: (imageHeight - height) / 2, width, height };
}
function adjustTone(data) {
  const brightness = Number($('#brightness').value), value = Number($('#contrast').value);
  const contrast = (259 * (value + 255)) / (255 * (259 - value)), shadowSteps = Number($('#shadow-steps').value);
  for (let i = 0; i < data.length; i += 4) {
    for (let channel = 0; channel < 3; channel++) data[i + channel] = Math.max(0, Math.min(255, contrast * (data[i + channel] - 128) + 128 + brightness));
    if (shadowSteps) {
      const luminance = data[i] * .299 + data[i + 1] * .587 + data[i + 2] * .114;
      const target = Math.round((luminance / 255) * (shadowSteps - 1)) * (255 / (shadowSteps - 1));
      const factor = luminance ? target / luminance : 0;
      data[i] = Math.min(255, data[i] * factor); data[i + 1] = Math.min(255, data[i + 1] * factor); data[i + 2] = Math.min(255, data[i + 2] * factor);
    }
  }
}
function removeBackground(data, width, height, bounds) {
  if (!$('#remove-bg').checked) return;
  const left = bounds.x, right = bounds.x + bounds.width - 1, top = bounds.y, bottom = bounds.y + bounds.height - 1;
  const corners = [[left,top],[right,top],[left,bottom],[right,bottom]].map(([x,y]) => (y * width + x) * 4);
  const background = [0, 1, 2].map(channel => corners.reduce((sum, index) => sum + data[index + channel], 0) / 4);
  const tolerance = Number($('#bg-tolerance').value);
  for (let i = 0; i < data.length; i += 4) if (Math.hypot(data[i] - background[0], data[i + 1] - background[1], data[i + 2] - background[2]) <= tolerance) data[i + 3] = 0;
}
function buildPalette(data, maximum) {
  const buckets = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 32) continue;
    const key = `${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`;
    const entry = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
    entry.count++; entry.r += data[i]; entry.g += data[i + 1]; entry.b += data[i + 2]; buckets.set(key, entry);
  }
  return [...buckets.values()].sort((a, b) => b.count - a.count).slice(0, maximum).map(entry => [entry.r / entry.count, entry.g / entry.count, entry.b / entry.count]);
}
function nearestColor(r, g, b, palette) {
  let best = palette[0] || [r, g, b], bestDistance = Infinity;
  for (const color of palette) { const distance = (r - color[0]) ** 2 + (g - color[1]) ** 2 + (b - color[2]) ** 2; if (distance < bestDistance) { bestDistance = distance; best = color; } }
  return best;
}
function applyPalette(data, width, height) {
  const palette = buildPalette(data, Number($('#palette-size').value)), dither = $('#dither').checked, working = new Float32Array(data);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4; if (data[i + 3] < 32) continue;
    const chosen = nearestColor(working[i], working[i + 1], working[i + 2], palette);
    const error = [working[i] - chosen[0], working[i + 1] - chosen[1], working[i + 2] - chosen[2]];
    data[i] = chosen[0]; data[i + 1] = chosen[1]; data[i + 2] = chosen[2];
    if (!dither) continue;
    [[1,0,7/16],[-1,1,3/16],[0,1,5/16],[1,1,1/16]].forEach(([dx,dy,weight]) => {
      const nx = x + dx, ny = y + dy; if (nx < 0 || nx >= width || ny >= height) return;
      const ni = (ny * width + nx) * 4; for (let channel = 0; channel < 3; channel++) working[ni + channel] += error[channel] * weight;
    });
  }
}
function cleanNoise(data, width, height) {
  if (!$('#cleanup').checked) return; const copy = new Uint8ClampedArray(data);
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const index = (y * width + x) * 4;
    const neighbors = [[x-1,y],[x+1,y],[x,y-1],[x,y+1]].map(([nx,ny]) => (ny * width + nx) * 4);
    if (copy[index + 3] > 0 && neighbors.every(i => copy[i + 3] === 0)) data[index + 3] = 0;
  }
}
function addOutline(data, width, height) {
  if (!$('#outline').checked) return; const copy = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const index = (y * width + x) * 4; if (copy[index + 3] > 0) continue;
    if ([[x-1,y],[x+1,y],[x,y-1],[x,y+1]].some(([nx,ny]) => nx >= 0 && nx < width && ny >= 0 && ny < height && copy[(ny * width + nx) * 4 + 3] > 64)) {
      data[index] = 22; data[index + 1] = 22; data[index + 2] = 22; data[index + 3] = 255;
    }
  }
}
function createPixelArt() {
  const size = Number($('#target-size').value), crop = getCropRect(), workingCanvas = document.createElement('canvas');
  workingCanvas.width = size; workingCanvas.height = size;
  const workingContext = workingCanvas.getContext('2d', { willReadFrequently: true }); workingContext.imageSmoothingEnabled = true;
  const scale = Math.min(size / crop.width, size / crop.height), drawWidth = Math.max(1, Math.round(crop.width * scale)), drawHeight = Math.max(1, Math.round(crop.height * scale));
  const drawX = Math.floor((size - drawWidth) / 2), align = $('#align').value;
  const drawY = align === 'top' ? 0 : align === 'bottom' ? size - drawHeight : Math.floor((size - drawHeight) / 2);
  workingContext.drawImage(sourceImage, crop.x, crop.y, crop.width, crop.height, drawX, drawY, drawWidth, drawHeight);
  const imageData = workingContext.getImageData(0, 0, size, size);
  adjustTone(imageData.data); removeBackground(imageData.data, size, size, { x: drawX, y: drawY, width: drawWidth, height: drawHeight }); applyPalette(imageData.data, size, size); cleanNoise(imageData.data, size, size); addOutline(imageData.data, size, size);
  if (!$('#transparent').checked) for (let i = 0; i < imageData.data.length; i += 4) if (imageData.data[i + 3] === 0) { imageData.data[i] = 244; imageData.data[i + 1] = 240; imageData.data[i + 2] = 232; imageData.data[i + 3] = 255; }
  canvas.width = size; canvas.height = size; canvasShell.style.setProperty('--canvas-ratio', '1 / 1'); cells = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = (y * size + x) * 4; cells.push({ x, y, w: 1, h: 1, color: `rgba(${imageData.data[i]},${imageData.data[i+1]},${imageData.data[i+2]},${imageData.data[i+3] / 255})`, row: y, col: x }); }
  resultReady = true; canvasEmpty.hidden = true; canvasShell.classList.add('editable'); buildOrder(); drawComplete(); setProgress(100);
  [playButton, restartButton, downloadButton].forEach(button => button.disabled = false); pauseButton.disabled = true;
  setStatus(`단일 게임 캐릭터가 완성되었습니다. ${size} × ${size} · 최대 ${$('#palette-size').value}색`);
}
function buildOrder() {
  animationOrder = cells.map((_, index) => index);
  if ($('#order').value === 'random') for (let i = animationOrder.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [animationOrder[i], animationOrder[j]] = [animationOrder[j], animationOrder[i]]; }
  else if ($('#order').value === 'center') { const middle = (canvas.width - 1) / 2; animationOrder.sort((a, b) => Math.hypot(cells[a].row - middle, cells[a].col - middle) - Math.hypot(cells[b].row - middle, cells[b].col - middle)); }
}
function drawCell(cell) { ctx.fillStyle = cell.color; ctx.fillRect(cell.x, cell.y, cell.w, cell.h); }
function drawComplete() { ctx.clearRect(0, 0, canvas.width, canvas.height); cells.forEach(drawCell); }
function animate(timestamp) {
  if (paused) return; const speed = Number($('#speed').value), batch = Math.max(1, Math.ceil(cells.length / (150 / speed)));
  if (!lastFrame || timestamp - lastFrame >= 12) { for (let count = 0; count < batch && cursor < animationOrder.length; count++, cursor++) drawCell(cells[animationOrder[cursor]]); setProgress((cursor / animationOrder.length) * 100); lastFrame = timestamp; }
  if (cursor < animationOrder.length) frameId = requestAnimationFrame(animate);
  else { pauseButton.disabled = true; playButton.disabled = false; downloadButton.disabled = false; setStatus('픽셀아트 표시가 완료되었습니다.'); }
}
function startAnimation(restart = false) {
  if (!resultReady) return setStatus('먼저 이미지를 변환해주세요.');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { drawComplete(); cursor = animationOrder.length; setProgress(100); return; }
  if (restart || cursor >= animationOrder.length) { buildOrder(); cursor = 0; ctx.clearRect(0, 0, canvas.width, canvas.height); setProgress(0); }
  paused = false; lastFrame = 0; playButton.disabled = true; pauseButton.disabled = false; downloadButton.disabled = true; setStatus('픽셀이 표시되는 중입니다…'); cancelAnimationFrame(frameId); frameId = requestAnimationFrame(animate);
}
function editPixel(event) {
  if (!resultReady) return; const rect = canvas.getBoundingClientRect();
  const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((event.clientX - rect.left) * canvas.width / rect.width)));
  const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((event.clientY - rect.top) * canvas.height / rect.height)));
  const cell = cells[y * canvas.width + x], tool = $('input[name="edit-tool"]:checked').value;
  cell.color = tool === 'eraser' ? 'rgba(0,0,0,0)' : $('#edit-color').value; drawComplete(); setStatus(`${x}, ${y} 픽셀을 보정했습니다.`);
}
canvas.addEventListener('pointerdown', event => { drawing = true; canvas.setPointerCapture(event.pointerId); editPixel(event); });
canvas.addEventListener('pointermove', event => { if (drawing) editPixel(event); });
canvas.addEventListener('pointerup', () => drawing = false); canvas.addEventListener('pointercancel', () => drawing = false);
form.addEventListener('submit', event => { event.preventDefault(); if (sourceImage) { setStatus('게임 캐릭터를 처리하는 중입니다…'); createPixelArt(); } });
playButton.addEventListener('click', () => startAnimation(false));
pauseButton.addEventListener('click', () => { paused = true; cancelAnimationFrame(frameId); playButton.disabled = false; pauseButton.disabled = true; downloadButton.disabled = false; setStatus('애니메이션을 일시정지했습니다.'); });
restartButton.addEventListener('click', () => startAnimation(true));
downloadButton.addEventListener('click', () => {
  if (!resultReady) return setStatus('먼저 이미지를 변환해주세요.');
  const exportCanvas = document.createElement('canvas'); exportCanvas.width = canvas.width; exportCanvas.height = canvas.height;
  const exportContext = exportCanvas.getContext('2d'); cells.forEach(cell => { exportContext.fillStyle = cell.color; exportContext.fillRect(cell.x, cell.y, 1, 1); });
  exportCanvas.toBlob(blob => { const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${sourceName}-game-character.png`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000); setStatus('투명 PNG 캐릭터를 저장했습니다.'); }, 'image/png');
});
