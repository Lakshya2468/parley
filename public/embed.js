/*! Beyond embed loader. Usage:
 *  <script src="https://YOUR-BEYOND-HOST/embed.js" data-agent="agt_xxx" defer></script>
 *  Optional: data-open="true" opens the chat on load.
 *  JS API: Beyond.open() · Beyond.close() · Beyond.toggle() · Beyond.identify({ userId, email, name, hash, metadata })
 */
(function () {
  // window.Parley is the old name; sites that still use it keep working.
  var queued = ((window.Beyond && window.Beyond.q) || []).concat((window.Parley && window.Parley.q) || []);
  if (window.Beyond && window.Beyond.__loaded) return;
  var script = document.currentScript || document.querySelector('script[src*="embed.js"][data-agent]');
  if (!script) return;
  var agentId = script.getAttribute("data-agent");
  var origin = new URL(script.src, location.href).origin;
  var P = "beyond-" + Math.random().toString(36).slice(2, 7);

  var css =
    "." + P + "-btn{position:fixed;bottom:20px;z-index:2147483000;width:58px;height:58px;border-radius:18px;border:0;cursor:pointer;display:grid;place-items:center;box-shadow:0 10px 30px -8px rgba(0,0,0,.35),inset 0 0 0 1px rgba(255,255,255,.15);transition:transform .2s cubic-bezier(.2,.9,.3,1.3)}" +
    "." + P + "-btn:hover{transform:translateY(-2px) scale(1.04)}" +
    "." + P + "-btn svg{width:26px;height:26px;transition:transform .25s,opacity .2s;position:absolute}" +
    "." + P + "-btn .x{opacity:0;transform:rotate(-90deg) scale(.6)}" +
    "." + P + "-btn.open .x{opacity:1;transform:none}." + P + "-btn.open .c{opacity:0;transform:rotate(90deg) scale(.6)}" +
    "." + P + "-dot{position:absolute;top:-3px;right:-3px;min-width:18px;height:18px;border-radius:9px;background:#e11d48;color:#fff;font:700 11px/18px system-ui,sans-serif;text-align:center;padding:0 5px;box-shadow:0 0 0 2px #fff;display:none}" +
    "." + P + "-label{position:fixed;bottom:31px;z-index:2147483000;background:#fff;color:#17150f;font:600 13px/1 system-ui,-apple-system,Segoe UI,sans-serif;padding:10px 14px;border-radius:12px;box-shadow:0 8px 24px -8px rgba(0,0,0,.3);cursor:pointer;animation:" + P + "-in .4s .8s both}" +
    "@keyframes " + P + "-in{from{opacity:0;transform:translateY(6px)}}" +
    "." + P + "-frame{position:fixed;bottom:90px;z-index:2147483001;width:400px;height:min(680px,calc(100vh - 120px));border:0;border-radius:18px;background:transparent;box-shadow:0 30px 80px -20px rgba(0,0,0,.45),0 0 0 1px rgba(0,0,0,.06);opacity:0;transform:translateY(12px) scale(.98);transform-origin:bottom right;pointer-events:none;transition:opacity .2s,transform .25s cubic-bezier(.2,.9,.3,1.1)}" +
    "." + P + "-frame.open{opacity:1;transform:none;pointer-events:auto}" +
    "@media (max-width:520px){." + P + "-frame{inset:0;width:100%;height:100%;border-radius:0;bottom:0}." + P + "-frame.open ~ ." + P + "-btn{display:none}}";

  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  var frame = document.createElement("iframe");
  frame.className = P + "-frame";
  frame.title = "Chat";
  frame.setAttribute("allow", "clipboard-write; microphone");
  frame.referrerPolicy = "strict-origin-when-cross-origin";

  var btn = document.createElement("button");
  btn.className = P + "-btn";
  btn.setAttribute("aria-label", "Open chat");
  btn.innerHTML =
    '<svg class="c" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>' +
    '<svg class="x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
    '<span class="' + P + '-dot"></span>';
  var dot = btn.querySelector("." + P + "-dot");

  var label = null, isOpen = false, loaded = false, ready = false, identity = null, unread = 0;

  function sendIdentity() { if (ready && identity) frame.contentWindow.postMessage({ type: "beyond:identify", identity: identity }, origin); }
  function load() {
    if (loaded) return;
    loaded = true;
    frame.src = origin + "/widget/" + encodeURIComponent(agentId) + "?embed=1&page=" + encodeURIComponent(location.href.slice(0, 400));
  }
  function setUnread(n) { unread = n; dot.style.display = n ? "block" : "none"; dot.textContent = n > 9 ? "9+" : String(n); }
  function set(open) {
    isOpen = open;
    load();
    frame.classList.toggle("open", open);
    btn.classList.toggle("open", open);
    btn.setAttribute("aria-label", open ? "Close chat" : "Open chat");
    if (label) label.style.display = open ? "none" : "";
    if (open) { setUnread(0); setTimeout(function () { frame.focus(); }, 200); }
  }
  btn.onclick = function () { set(!isOpen); };

  window.addEventListener("message", function (e) {
    if (e.origin !== origin || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.type === "beyond:close") set(false);
    if (e.data.type === "beyond:ready") { ready = true; sendIdentity(); }
    if (e.data.type === "beyond:unread" && !isOpen) setUnread(unread + 1);
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen) set(false); });

  fetch(origin + "/api/public/" + encodeURIComponent(agentId))
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (cfg) {
      if (!cfg || cfg.status === "paused") return;
      var a = cfg.appearance, side = a.position === "left" ? "left" : "right";
      btn.style[side] = "20px";
      frame.style[side] = "20px";
      frame.style.transformOrigin = "bottom " + side;
      btn.style.background = a.accent;
      btn.style.color = ink(a.accent);
      document.body.appendChild(frame);
      document.body.appendChild(btn);
      if (a.bubbleLabel) {
        label = document.createElement("div");
        label.className = P + "-label";
        label.textContent = a.bubbleLabel;
        label.style[side] = "88px";
        label.onclick = function () { set(true); };
        document.body.appendChild(label);
      }
      // Preload so the first open is instant (requestIdleCallback takes an options object, not a delay).
      if (window.requestIdleCallback) window.requestIdleCallback(load, { timeout: 3000 });
      else setTimeout(load, 1200);
      if (script.getAttribute("data-open") === "true") set(true);
    })
    .catch(function () { /* offline or blocked: the page works as if the widget weren't there */ });

  function ink(hex) {
    var m = String(hex).replace("#", "").match(/.{2}/g);
    if (!m) return "#fff";
    var l = m.map(function (x) { var c = parseInt(x, 16) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] > 0.45 ? "#17150f" : "#fff";
  }

  window.Beyond = {
    __loaded: true,
    open: function () { set(true); },
    close: function () { set(false); },
    toggle: function () { set(!isOpen); },
    // Identity is verified on the server: hash = HMAC-SHA256(identitySecret, userId + "|" + email).
    identify: function (u) { identity = u || null; sendIdentity(); },
  };
  window.Parley = window.Beyond;
  for (var i = 0; i < queued.length; i++) window.Beyond.identify(queued[i]);
})();
