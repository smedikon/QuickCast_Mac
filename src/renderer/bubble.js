const video = document.getElementById('camVideo');
const ring = document.getElementById('bubbleRing');
const controls = document.getElementById('bubbleControls');
const mirrorBtn = document.getElementById('mirrorBtn');
const hideBtn = document.getElementById('hideBtn');

let currentStream = null;
let currentDeviceId = null;

async function ensureStream(deviceId) {
  if (currentStream && currentDeviceId === (deviceId || '')) {
    return;
  }
  if (currentStream) {
    currentStream.getTracks().forEach((t) => t.stop());
    currentStream = null;
  }
  try {
    const constraints = {
      video: deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 640 } }
        : { width: { ideal: 640 }, height: { ideal: 640 } },
      audio: false
    };
    currentStream = await navigator.mediaDevices.getUserMedia(constraints);
    currentDeviceId = deviceId || '';
    video.srcObject = currentStream;
    await video.play().catch(() => {});
  } catch {
    // Camera unavailable or denied; bubble stays cleanly empty
  }
}

function stopStream() {
  if (currentStream) {
    currentStream.getTracks().forEach((t) => t.stop());
    currentStream = null;
  }
  currentDeviceId = null;
  video.srcObject = null;
}

window.bubbleApi.onConfig((cfg) => {
  const px = cfg.pxSize || 176;
  ring.style.width = `${px}px`;
  ring.style.height = `${px}px`;

  if (cfg.mirrored) {
    video.classList.add('mirrored');
  } else {
    video.classList.remove('mirrored');
  }

  controls.querySelectorAll('button[data-size]').forEach((b) => {
    b.classList.toggle('active', b.dataset.size === cfg.size);
  });

  if (cfg.active && cfg.visible !== false) {
    ensureStream(cfg.deviceId || '');
  } else {
    stopStream();
  }
});

let dragging = false;
let lastX = 0;
let lastY = 0;

ring.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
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
    window.bubbleApi.sendDragDelta(dx, dy);
  }
});

window.addEventListener('mouseup', () => {
  if (dragging) {
    dragging = false;
    window.bubbleApi.endDrag();
  }
});

controls.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.size) {
    window.bubbleApi.setSize(btn.dataset.size);
  } else if (btn.id === 'mirrorBtn') {
    window.bubbleApi.toggleMirror();
  } else if (btn.id === 'hideBtn') {
    window.bubbleApi.hideBubble();
  }
});
