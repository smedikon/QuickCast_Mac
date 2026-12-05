const numEl = document.getElementById('num');
window.countdownApi.onTick((n) => {
  numEl.textContent = String(n);
});
