let timerId = null;

self.onmessage = (e) => {
  const { cmd, fps } = e.data || {};
  if (cmd === 'start') {
    if (timerId) clearInterval(timerId);
    const interval = Math.max(16, Math.round(1000 / (fps || 30)));
    timerId = setInterval(() => {
      self.postMessage({ tick: Date.now() });
    }, interval);
  } else if (cmd === 'stop') {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }
};
