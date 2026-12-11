/* Prospect OS live chat widget. Human-answered; no chatbot.
   Paste: <script src="https://YOUR-PROSPECT-OS/live-chat-widget.js"
                 data-workspace-id="WORKSPACE-UUID" data-position="left" async></script>
   Professional visitor panel (Wilson, 11 Dec 2026): branded header
   naming who answers, timestamped bubbles, waiting indicator, and a
   real notification on every agent reply — sound (preloaded and
   unlocked on the visitor's first interaction, so autoplay policy
   cannot silently swallow it), unread badge, pulsing launcher and
   flashing page title until the panel is opened. Mute toggle inside.
   Renders nothing until the workspace enables chat with a named
   answerer; never claims a human is online. */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var workspaceId = script.getAttribute('data-workspace-id');
  if (!workspaceId) return;
  var side = script.getAttribute('data-position') === 'right' ? 'right' : 'left';
  var origin = new URL(script.src).origin;
  var api = origin + '/api/live-chat/public';
  var ORANGE = '#ea580c', ORANGE_DARK = '#c2410c', INK = '#111827', MUTED = '#6b7280';

  var muted = false;
  try { muted = localStorage.getItem('prospect-os-chat-muted') === '1'; } catch (e) {}

  /* ---- notification sound (Wilson, 11 Dec 2026: still silent live) ----
     Root causes fixed: (1) /sounds/*.mp3.b64 was not a public path, so
     signed-out visitors were redirected to the login page and atob()
     choked on HTML — proxy now serves /sounds/ publicly and we validate
     the response; (2) unlock ran once, often before the tone finished
     loading, so the gesture was wasted — unlock now retries on every
     interaction until it succeeds; (3) any file failure falls back to a
     WebAudio two-tone chime, so a reply is never silent. */
  var toneAudio = null, toneReady = false, toneLoading = false, audioUnlocked = false, audioCtx = null;
  function loadTone() {
    if (toneReady || toneLoading) return;
    toneLoading = true;
    fetch(origin + '/sounds/notification.mp3.b64')
      .then(function (r) { if (!r.ok) throw new Error('tone ' + r.status); return r.text(); })
      .then(function (encoded) {
        var clean = encoded.replace(/\s/g, '');
        if (!/^[A-Za-z0-9+/=]+$/.test(clean)) throw new Error('tone not base64');
        var binary = atob(clean);
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        toneAudio = new Audio(URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' })));
        toneAudio.volume = 1; toneAudio.preload = 'auto'; toneReady = true;
      })
      .catch(function () { toneLoading = false; /* WebAudio fallback covers us */ });
  }
  function beep() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      [880, 1318].forEach(function (freq, i) {
        var osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
        osc.type = 'sine'; osc.frequency.value = freq;
        var t = audioCtx.currentTime + i * 0.16;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.start(t); osc.stop(t + 0.35);
      });
    } catch (e) {}
  }
  function unlockTone() {
    loadTone();
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx && !audioCtx) audioCtx = new Ctx();
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) {}
    if (toneAudio && !audioUnlocked) {
      var wasMuted = toneAudio.muted; toneAudio.muted = true;
      var p = toneAudio.play();
      if (p && p.then) p.then(function () {
        toneAudio.pause(); toneAudio.currentTime = 0; toneAudio.muted = wasMuted; audioUnlocked = true;
      }).catch(function () { toneAudio.muted = wasMuted; });
    }
  }
  document.addEventListener('pointerdown', unlockTone);
  document.addEventListener('keydown', unlockTone);
  document.addEventListener('touchstart', unlockTone, { passive: true });
  loadTone();
  function playTone() {
    if (muted) return;
    if (!toneAudio) { loadTone(); beep(); return; }
    try {
      toneAudio.currentTime = 0; toneAudio.volume = 1;
      var p = toneAudio.play();
      if (p && p.catch) p.catch(function () { beep(); });
    } catch (e) { beep(); }
  }

  function el(tag, style, text) {
    var node = document.createElement(tag);
    if (style) node.setAttribute('style', style);
    if (text) node.textContent = text;
    return node;
  }
  function timeOf(iso) {
    try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }

  fetch(api + '?workspaceId=' + encodeURIComponent(workspaceId))
    .then(function (r) { return r.json(); })
    .then(function (config) { if (config.enabled) render(config); })
    .catch(function () { /* stay silent if unreachable */ });

  function render(config) {
    var answerer = config.answererName || 'our team';
    var workspaceName = config.workspaceName || 'Chat with us';
    var style = el('style', null,
      '@keyframes pos-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}' +
      '@keyframes pos-dot{0%,60%,100%{opacity:.25}30%{opacity:1}}' +
      '.pos-pulse{animation:pos-pulse .9s ease-in-out infinite}' +
      '@media (max-width:640px){.pos-launcher{bottom:88px !important}.pos-panel{bottom:152px !important;height:min(560px,calc(100dvh - 168px)) !important}}' +
      '.pos-dot{animation:pos-dot 1.2s infinite;display:inline-block}');
    document.head.appendChild(style);

    var launcher = el('button',
      'position:fixed;' + side + ':20px;bottom:20px;z-index:99999;display:flex;align-items:center;gap:8px;' +
      'padding:13px 20px;border:0;border-radius:999px;background:linear-gradient(135deg,' + ORANGE + ',' + ORANGE_DARK + ');' +
      'color:#fff;font:600 14px system-ui,-apple-system,sans-serif;cursor:pointer;box-shadow:0 10px 28px rgba(234,88,12,.45)');
    launcher.className = 'pos-launcher';
    launcher.setAttribute('aria-label', 'Open chat with ' + workspaceName);
    var launcherLabel = el('span', null, 'Chat with us');
    var badge = el('span',
      'display:none;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#fff;color:' + ORANGE_DARK +
      ';font:700 12px/20px system-ui,sans-serif;text-align:center');
    launcher.append(el('span', 'font-size:16px;line-height:1', '💬'), launcherLabel, badge);

    var panel = el('div',
      'position:fixed;' + side + ':20px;bottom:84px;z-index:99999;width:min(372px,calc(100vw - 24px));' +
      'height:min(560px,calc(100dvh - 110px));display:none;flex-direction:column;overflow:hidden;border-radius:20px;' +
      'background:#fff;color:' + INK + ';font:14px/1.45 system-ui,-apple-system,sans-serif;' +
      'box-shadow:0 24px 64px rgba(17,24,39,.35);border:1px solid rgba(17,24,39,.08)');
    panel.className = 'pos-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Chat with ' + workspaceName);

    /* header */
    var header = el('div',
      'display:flex;align-items:center;gap:12px;padding:16px;color:#fff;' +
      'background:linear-gradient(135deg,' + ORANGE + ',' + ORANGE_DARK + ')');
    var avatar = el('div',
      'width:42px;height:42px;flex:0 0 42px;border-radius:50%;background:rgba(255,255,255,.22);' +
      'display:flex;align-items:center;justify-content:center;font:700 17px system-ui,sans-serif',
      (answerer || 'S').trim().charAt(0).toUpperCase());
    var headText = el('div', 'flex:1;min-width:0');
    headText.append(
      el('div', 'font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis', workspaceName),
      el('div', 'font-size:12px;opacity:.92', 'Answered by ' + answerer),
      el('div', 'font-size:11px;opacity:.85', config.message || ''));
    var muteBtn = el('button', 'border:0;background:rgba(255,255,255,.18);color:#fff;border-radius:999px;width:32px;height:32px;cursor:pointer;font-size:14px', muted ? '🔇' : '🔊');
    muteBtn.type = 'button'; muteBtn.title = muted ? 'Unmute notifications' : 'Mute notifications';
    muteBtn.setAttribute('aria-label', muteBtn.title);
    var minBtn = el('button', 'border:0;background:rgba(255,255,255,.18);color:#fff;border-radius:999px;width:32px;height:32px;cursor:pointer;font-size:16px', '–');
    minBtn.type = 'button'; minBtn.title = 'Minimise chat'; minBtn.setAttribute('aria-label', 'Minimise chat');
    var testBtn = el('button', 'border:0;background:rgba(255,255,255,.18);color:#fff;border-radius:999px;width:32px;height:32px;cursor:pointer;font-size:14px', '🔔');
    testBtn.type = 'button'; testBtn.title = 'Test notification sound'; testBtn.setAttribute('aria-label', 'Test notification sound');
    testBtn.onclick = function () { muted = false; muteBtn.textContent = '🔊'; try { localStorage.setItem('prospect-os-chat-muted', '0'); } catch (e) {} unlockTone(); playTone(); };
    header.append(avatar, headText, testBtn, muteBtn, minBtn);

    var log = el('div', 'flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:16px;background:#fff7ed');
    var waiting = el('div', 'display:none;align-self:flex-start;background:#fff;border:1px solid #fed7aa;color:' + MUTED +
      ';padding:8px 12px;border-radius:14px 14px 14px 4px;font-size:12px');
    waiting.innerHTML = 'Waiting for a reply <span class="pos-dot">●</span><span class="pos-dot" style="animation-delay:.2s">●</span><span class="pos-dot" style="animation-delay:.4s">●</span>';

    var form = el('div', 'display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-top:1px solid #f3f4f6;background:#fff');
    var field = 'width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #e5e7eb;border-radius:12px;font:inherit;outline:none';
    var name = el('input', field); name.placeholder = 'Your name (optional)'; name.autocomplete = 'name';
    var email = el('input', field); email.placeholder = 'Email for a reply if we miss you (optional)'; email.type = 'email'; email.autocomplete = 'email';
    var consentLabel = el('label', 'display:flex;gap:7px;align-items:flex-start;font-size:12px;color:#4b5563;cursor:pointer');
    var consent = el('input', 'margin-top:2px'); consent.type = 'checkbox';
    consentLabel.append(consent, document.createTextNode('I agree to be contacted about this enquiry.'));
    var error = el('div', 'display:none;color:#b91c1c;font-size:12px');
    var row = el('div', 'display:flex;gap:8px;align-items:flex-end');
    var input = el('textarea', field + ';flex:1;resize:none;max-height:110px');
    input.placeholder = 'Write your message…'; input.rows = 1;
    input.setAttribute('aria-label', 'Write your message');
    var send = el('button',
      'flex:0 0 auto;width:44px;height:44px;border:0;border-radius:50%;cursor:pointer;color:#fff;font-size:17px;' +
      'background:linear-gradient(135deg,' + ORANGE + ',' + ORANGE_DARK + ');box-shadow:0 6px 16px rgba(234,88,12,.4)', '➤');
    send.type = 'button'; send.title = 'Send message'; send.setAttribute('aria-label', 'Send message');
    row.append(input, send);
    var foot = el('div', 'text-align:center;font-size:11px;color:#9ca3af', 'Powered by Prospect OS · Enter to send · 🔔 tests the sound');
    form.append(name, email, consentLabel, error, row, foot);
    panel.append(header, log, form);
    document.body.append(launcher, panel);

    var conversationId = null, pollTimer = null, unread = 0, baseline = false;
    var seenIds = {}; var localBodies = [];
    try { conversationId = sessionStorage.getItem('prospect-os-chat-' + workspaceId); } catch (e) {}

    var originalTitle = document.title, titleTimer = null;
    function flashTitle() {
      if (titleTimer) return;
      var on = false;
      titleTimer = setInterval(function () {
        document.title = on ? originalTitle : '💬 New message — ' + workspaceName; on = !on;
      }, 1000);
    }
    function stopFlash() {
      if (titleTimer) clearInterval(titleTimer);
      titleTimer = null; document.title = originalTitle;
    }
    function notify() {
      playTone();
      if (panel.style.display === 'none' || document.hidden) {
        unread += 1;
        badge.textContent = String(unread); badge.style.display = 'inline-block';
        launcher.classList.add('pos-pulse');
        flashTitle();
        if (window.Notification && Notification.permission === 'granted') {
          try { new Notification('New message from ' + workspaceName, { body: answerer + ' replied to your chat.' }); } catch (e) {}
        }
      }
    }
    function openPanel() {
      panel.style.display = 'flex';
      unread = 0; badge.style.display = 'none';
      launcher.classList.remove('pos-pulse'); stopFlash(); unlockTone();
      log.scrollTop = log.scrollHeight;
      setTimeout(function () { input.focus(); }, 50);
      if (conversationId) poll();
    }
    function closePanel() { panel.style.display = 'none'; }
    launcher.onclick = function () { panel.style.display === 'none' ? openPanel() : closePanel(); };
    minBtn.onclick = closePanel;
    document.addEventListener('visibilitychange', function () { if (!document.hidden && panel.style.display !== 'none') stopFlash(); });
    muteBtn.onclick = function () {
      muted = !muted;
      muteBtn.textContent = muted ? '🔇' : '🔊';
      muteBtn.title = muted ? 'Unmute notifications' : 'Mute notifications';
      try { localStorage.setItem('prospect-os-chat-muted', muted ? '1' : '0'); } catch (e) {}
      if (!muted) { unlockTone(); playTone(); }
    };

    function addMessage(m, isNew) {
      if (m.id && seenIds[m.id]) return;
      if (m.id) seenIds[m.id] = true;
      // Server echo of a message already shown optimistically.
      if (m.sender === 'visitor' && String(m.id).indexOf('local-') !== 0) {
        var echo = localBodies.indexOf(m.body);
        if (echo !== -1) { localBodies.splice(echo, 1); return; }
      }
      var wrap = el('div', 'display:flex;flex-direction:column;max-width:86%;' +
        (m.sender === 'visitor' ? 'align-self:flex-end;align-items:flex-end'
          : m.sender === 'system' ? 'align-self:center;align-items:center' : 'align-self:flex-start;align-items:flex-start'));
      var bubble = el('div',
        'padding:10px 13px;white-space:pre-wrap;word-break:break-word;' +
        (m.sender === 'visitor'
          ? 'background:linear-gradient(135deg,' + ORANGE + ',' + ORANGE_DARK + ');color:#fff;border-radius:16px 16px 4px 16px'
          : m.sender === 'system'
            ? 'background:#fff;border:1px solid #fed7aa;color:' + MUTED + ';font-size:12px;text-align:center;border-radius:12px'
            : 'background:#fff;border:1px solid #f3f4f6;color:' + INK + ';border-radius:16px 16px 16px 4px;box-shadow:0 2px 8px rgba(17,24,39,.06)'),
        m.body);
      wrap.appendChild(bubble);
      if (m.sender !== 'system') {
        wrap.appendChild(el('div', 'font-size:10px;color:#9ca3af;margin-top:3px',
          (m.sender === 'agent' ? answerer + ' · ' : 'You · ') + timeOf(m.created_at)));
      }
      log.insertBefore(wrap, waiting.parentNode === log ? waiting : null);
      log.scrollTop = log.scrollHeight;
      if (isNew && (m.sender === 'agent' || (m.sender === 'system' && /TKT-[A-Z2-9]{6}/.test(m.body)))) { waiting.style.display = 'none'; notify(); }
    }
    log.appendChild(waiting);

    function poll() {
      if (!conversationId) return;
      fetch(api + '?workspaceId=' + encodeURIComponent(workspaceId) +
        '&conversationId=' + encodeURIComponent(conversationId))
        .then(function (r) { return r.json(); })
        .then(function (data) {
          (data.messages || []).forEach(function (m) { addMessage(m, baseline); });
          baseline = true;
          if (data.agentTyping) {
            waiting.innerHTML = answerer + ' is typing <span class="pos-dot">●</span><span class="pos-dot" style="animation-delay:.2s">●</span><span class="pos-dot" style="animation-delay:.4s">●</span>';
            waiting.style.display = 'block'; log.scrollTop = log.scrollHeight;
          } else if (waiting.textContent.indexOf('is typing') !== -1) {
            waiting.style.display = 'none';
          }
          if (data.status === 'closed') {
            clearInterval(pollTimer); waiting.style.display = 'none';
            addMessage({ id: 'closed-note', sender: 'system', body: 'This conversation is closed. Thank you for chatting with us.', created_at: new Date().toISOString() }, false);
            input.disabled = true; send.disabled = true; input.placeholder = 'Conversation closed';
          }
        })
        .catch(function () { /* retry next poll */ });
    }
    function startPolling() {
      if (pollTimer) clearInterval(pollTimer);
      poll(); pollTimer = setInterval(poll, 3000);
    }
    if (conversationId) { // resumed after refresh: history without re-notifying
      name.style.display = 'none'; email.style.display = 'none'; consentLabel.style.display = 'none';
      startPolling();
    } else {
      addMessage({ id: 'welcome', sender: 'agent', body: 'Hi, I’m ' + answerer + '. How can I help you today?', created_at: new Date().toISOString() }, false);
      baseline = true;
    }

    function showError(text) { error.textContent = text || ''; error.style.display = text ? 'block' : 'none'; }
    function submit() {
      var body = input.value.trim();
      if (!body) return;
      if (!conversationId && !consent.checked) { showError('Please tick the consent box so we can reply to you.'); return; }
      showError(''); unlockTone();
      if (window.Notification && Notification.permission === 'default') {
        try { Notification.requestPermission(); } catch (e) {}
      }
      send.disabled = true; send.style.opacity = '.55';
      fetch(api, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: workspaceId, conversationId: conversationId,
          name: name.value.trim() || undefined, email: email.value.trim() || undefined, body: body,
        }),
      }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
        .then(function (result) {
          if (!result.ok) { showError(result.data.error || 'Message could not be sent.'); return; }
          localBodies.push(body);
          addMessage({ id: 'local-' + Date.now(), sender: 'visitor', body: body, created_at: new Date().toISOString() }, false);
          input.value = ''; input.style.height = 'auto';
          waiting.style.display = 'block'; log.scrollTop = log.scrollHeight;
          if (!conversationId) {
            conversationId = result.data.conversationId;
            try { sessionStorage.setItem('prospect-os-chat-' + workspaceId, conversationId); } catch (e) {}
            name.style.display = 'none'; email.style.display = 'none'; consentLabel.style.display = 'none';
            startPolling();
          }
        })
        .catch(function () { showError('Message could not be sent. Check your connection.'); })
        .finally(function () { send.disabled = false; send.style.opacity = '1'; input.focus(); });
    }
    send.onclick = submit;
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    });
    var lastTypingSent = 0;
    input.addEventListener('input', function () {
      if (conversationId && Date.now() - lastTypingSent > 2500) {
        lastTypingSent = Date.now();
        fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'typing', workspaceId: workspaceId, conversationId: conversationId }) }).catch(function () {});
      }
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 110) + 'px';
    });
  }
})();
