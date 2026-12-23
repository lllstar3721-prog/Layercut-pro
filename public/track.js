(() => {
  const track = event => fetch("/api/track", { method: "POST", body: JSON.stringify({ event }), keepalive: true }).catch(() => {});
  try {
    const day = new Date().toDateString();
    if (!localStorage.lcSeen) { track("visit"); localStorage.lcSeen = "1"; }
    if (localStorage.lcDay !== day) { track("daily"); localStorage.lcDay = day; }
  } catch {}
  document.addEventListener("click", e => {
    if (e.target.closest("#dl")) track("download");
    if (e.target.closest("#contact a")) track("contact");
  });
  const dl = document.getElementById("dl");
  if (dl) fetch("/api/config").then(r => r.json()).then(c => { if (c.link) dl.href = c.link; }).catch(() => {});
})();
