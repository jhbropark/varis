// kit-bridge-v2: opaque, non-authorizing reference; no analytics or outbound requests.
(() => {
  const m = /^#([0-9a-f]{32})\.(v[0-2]{3})$/.exec(location.hash);
  try { history.replaceState(null, '', location.pathname); } catch {}
  try {
    sessionStorage.removeItem('kit.ref.v2');
    sessionStorage.removeItem('kit.ref.at.v2');
    if (m) {
      sessionStorage.setItem('kit.ref.at.v2', String(Date.now()));
      sessionStorage.setItem('kit.ref.v2', m[1]);
    }
  } catch {}
  if (m) location.replace('/portfolio-check#kit-' + m[2]);
})();
