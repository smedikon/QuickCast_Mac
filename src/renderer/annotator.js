(function () {
  const canvas = document.getElementById('annotatorCanvas');
  const ctx = canvas.getContext('2d');
  const laserBtn = document.getElementById('laserBtn');
  const undoDrawBtn = document.getElementById('undoDrawBtn');
  const clearDrawBtn = document.getElementById('clearDrawBtn');
  const doneDrawBtn = document.getElementById('doneDrawBtn');

  let state = {
    drawing: false,
    tool: 'pen',
    colorToken: '--color-accent',
    laserFade: false
  };
  let strokes = [];
  let activeStroke = null;
  let rafId = null;

  const LASER_FADE_MS = 1800;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (typeof ctx.setTransform === 'function') {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    render();
  }

  function resolveTokenColor(tokenName) {
    const cs = getComputedStyle(document.documentElement);
    const val = (cs.getPropertyValue(tokenName || '--color-accent') || '').trim();
    return val || 'rgb(242, 178, 51)';
  }

  function syncToolbarUI() {
    if (document.body && document.body.classList) {
      document.body.classList.toggle('is-drawing', Boolean(state.drawing));
    }
    document.querySelectorAll('[data-annotator-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.annotatorTool === state.tool);
    });
    document.querySelectorAll('[data-annotator-color]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.annotatorColor === state.colorToken);
    });
    if (laserBtn) {
      laserBtn.classList.toggle('active', Boolean(state.laserFade));
    }
  }

  function drawStroke(s, alpha) {
    const color = s.color || resolveTokenColor(s.colorToken);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (s.tool === 'pen') {
      if (s.points.length < 2) {
        const p = s.points[0];
        if (p) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i += 1) {
          ctx.lineTo(s.points[i].x, s.points[i].y);
        }
        ctx.stroke();
      }
    } else if (s.tool === 'box') {
      const x = Math.min(s.start.x, s.end.x);
      const y = Math.min(s.start.y, s.end.y);
      const w = Math.abs(s.end.x - s.start.x);
      const h = Math.abs(s.end.y - s.start.y);
      ctx.strokeRect(x, y, w, h);
    } else if (s.tool === 'arrow') {
      const dx = s.end.x - s.start.x;
      const dy = s.end.y - s.start.y;
      const angle = Math.atan2(dy, dx);
      const headLen = 14;

      ctx.beginPath();
      ctx.moveTo(s.start.x, s.start.y);
      ctx.lineTo(s.end.x, s.end.y);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(s.end.x, s.end.y);
      ctx.lineTo(
        s.end.x - headLen * Math.cos(angle - Math.PI / 6),
        s.end.y - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.moveTo(s.end.x, s.end.y);
      ctx.lineTo(
        s.end.x - headLen * Math.cos(angle + Math.PI / 6),
        s.end.y - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.stroke();
    }

    ctx.restore();
  }

  function render() {
    const now = performance.now();
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    let needsAnim = false;
    const kept = [];

    for (const s of strokes) {
      if (s.laserFade && s.endedAt) {
        const age = now - s.endedAt;
        if (age >= LASER_FADE_MS) continue;
        const alpha = Math.max(0, 1 - age / LASER_FADE_MS);
        drawStroke(s, alpha);
        needsAnim = true;
      } else {
        drawStroke(s, 1);
      }
      kept.push(s);
    }
    strokes = kept;

    if (activeStroke) {
      drawStroke(activeStroke, 1);
    }

    if (needsAnim) {
      rafId = window.requestAnimationFrame(render);
    } else {
      rafId = null;
    }
  }

  function scheduleRender() {
    if (!rafId) {
      rafId = window.requestAnimationFrame(render);
    }
  }

  canvas.addEventListener('mousedown', (e) => {
    if (!state.drawing) return;
    const pt = { x: e.clientX, y: e.clientY };
    const color = resolveTokenColor(state.colorToken);
    if (state.tool === 'pen') {
      activeStroke = { tool: 'pen', color, colorToken: state.colorToken, points: [pt], laserFade: state.laserFade };
    } else {
      activeStroke = { tool: state.tool, color, colorToken: state.colorToken, start: pt, end: pt, laserFade: state.laserFade };
    }
    render();
  });

  window.addEventListener('mousemove', (e) => {
    if (!activeStroke) return;
    const pt = { x: e.clientX, y: e.clientY };
    if (activeStroke.tool === 'pen') {
      activeStroke.points.push(pt);
    } else {
      activeStroke.end = pt;
    }
    render();
  });

  window.addEventListener('mouseup', () => {
    if (!activeStroke) return;
    activeStroke.endedAt = performance.now();
    strokes.push(activeStroke);
    activeStroke = null;
    scheduleRender();
  });

  document.querySelectorAll('[data-annotator-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tool = btn.dataset.annotatorTool || 'pen';
      syncToolbarUI();
    });
  });

  document.querySelectorAll('[data-annotator-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.colorToken = btn.dataset.annotatorColor || '--color-accent';
      syncToolbarUI();
    });
  });

  if (laserBtn) {
    laserBtn.addEventListener('click', () => {
      state.laserFade = !state.laserFade;
      syncToolbarUI();
    });
  }

  if (undoDrawBtn) {
    undoDrawBtn.addEventListener('click', () => {
      strokes.pop();
      render();
    });
  }

  if (clearDrawBtn) {
    clearDrawBtn.addEventListener('click', () => {
      strokes = [];
      activeStroke = null;
      render();
    });
  }

  if (doneDrawBtn) {
    doneDrawBtn.addEventListener('click', () => {
      window.annotatorApi?.exitDraw();
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      window.annotatorApi?.exitDraw();
    }
  });

  if (window.annotatorApi) {
    window.annotatorApi.onState((next) => {
      state = { ...state, ...(next || {}) };
      syncToolbarUI();
    });
    window.annotatorApi.onCommand((cmd) => {
      if (cmd === 'undo') {
        strokes.pop();
        render();
      } else if (cmd === 'clear') {
        strokes = [];
        activeStroke = null;
        render();
      }
    });
  }

  window.addEventListener('resize', resize);
  syncToolbarUI();
  resize();
})();
