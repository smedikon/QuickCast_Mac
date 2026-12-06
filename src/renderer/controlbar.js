const dragHandle = document.getElementById('dragHandle');
const recDot = document.getElementById('recDot');
const timerLabel = document.getElementById('timerLabel');
const pauseBtn = document.getElementById('pauseBtn');
const micBtn = document.getElementById('micBtn');
const camBtn = document.getElementById('camBtn');
const drawBtn = document.getElementById('drawBtn');
const markerBtn = document.getElementById('markerBtn');
const stopBtn = document.getElementById('stopBtn');

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

window.controlBarApi.onState((state) => {
  timerLabel.textContent = formatTime(state.elapsedSec);
  const isPaused = state.status === 'paused';
  recDot.classList.toggle('paused', isPaused);
  pauseBtn.textContent = isPaused ? 'Resume' : 'Pause';

  micBtn.textContent = state.micMuted ? 'Mic muted' : 'Mic on';
  micBtn.classList.toggle('off', Boolean(state.micMuted));

  const camOn = Boolean(state.cameraEnabled && state.cameraVisible);
  camBtn.disabled = false;
  camBtn.textContent = camOn ? 'Cam on' : 'Cam off';
  camBtn.classList.toggle('off', !camOn);

  const drawing = Boolean(state.annotatorDrawing);
  drawBtn.classList.toggle('active', drawing);
  drawBtn.textContent = drawing ? 'Drawing' : 'Draw';
});

let dragging = false;
let lastX = 0;
let lastY = 0;

dragHandle.addEventListener('mousedown', (e) => {
  dragging = true;
  lastX = e.screenX;
  lastY = e.screenY;
});

window.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  const dx = e.screenX - lastX;
  const dy = e.screenY - lastY;
  lastX = e.screenX;
  lastY = e.screenY;
  if (dx !== 0 || dy !== 0) {
    window.controlBarApi.dragDelta(dx, dy);
  }
});

window.addEventListener('mouseup', () => {
  dragging = false;
});

pauseBtn.addEventListener('click', () => window.controlBarApi.sendAction('toggle-pause'));
micBtn.addEventListener('click', () => window.controlBarApi.sendAction('toggle-mic'));
camBtn.addEventListener('click', () => window.controlBarApi.sendAction('toggle-camera'));
drawBtn.addEventListener('click', () => window.controlBarApi.sendAction('toggleDraw'));
markerBtn.addEventListener('click', () => window.controlBarApi.sendAction('add-marker'));
stopBtn.addEventListener('click', () => window.controlBarApi.sendAction('stop'));
