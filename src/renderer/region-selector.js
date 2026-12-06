(function () {
  const overlay = document.getElementById('regionOverlay');
  const box = document.getElementById('regionBox');
  const dims = document.getElementById('regionDims');

  let initData = {
    displayId: null,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1
  };
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let currentRect = null;

  if (window.regionSelectorApi && window.regionSelectorApi.onInit) {
    window.regionSelectorApi.onInit((payload) => {
      if (payload) {
        initData = {
          displayId: payload.displayId ?? null,
          bounds: payload.bounds || initData.bounds,
          scaleFactor: payload.scaleFactor || 1
        };
      }
    });
  }

  function updateBox(x1, y1, x2, y2) {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    currentRect = { x: left, y: top, width, height };

    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
    box.classList.add('active');
    dims.textContent = `${Math.round(width)} × ${Math.round(height)}`;
  }

  function confirmSelection() {
    if (!currentRect || currentRect.width < 16 || currentRect.height < 16) return;
    const payload = {
      x: Math.round((initData.bounds?.x || 0) + currentRect.x),
      y: Math.round((initData.bounds?.y || 0) + currentRect.y),
      width: Math.round(currentRect.width),
      height: Math.round(currentRect.height),
      displayId: initData.displayId,
      scaleFactor: initData.scaleFactor || 1
    };
    window.regionSelectorApi?.confirm(payload);
  }

  overlay.addEventListener('mousedown', (e) => {
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    updateBox(startX, startY, startX, startY);
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    updateBox(startX, startY, e.clientX, e.clientY);
  });

  window.addEventListener('mouseup', (e) => {
    if (!dragging) return;
    dragging = false;
    updateBox(startX, startY, e.clientX, e.clientY);
    if (currentRect && currentRect.width >= 16 && currentRect.height >= 16) {
      confirmSelection();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      window.regionSelectorApi?.cancel();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      confirmSelection();
    }
  });
})();
