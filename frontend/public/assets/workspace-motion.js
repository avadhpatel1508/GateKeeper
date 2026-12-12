function startMotion() {
  // The kit starts scanning as soon as it loads, so wait for React to mount the workspace.
  void import('./moments/moments.js').catch(() => { /* The heading still renders. */ })
}

if (document.querySelector('#root [data-moment]')) {
  startMotion()
} else {
  document.addEventListener('gatekeeper:workspace-ready', startMotion, { once: true })
}
