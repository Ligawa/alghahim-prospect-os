/* Prospect OS live chat widget (§3.4). Human-answered; no chatbot.
   Paste: <script src="https://YOUR-PROSPECT-OS/live-chat-widget.js"
                 data-workspace-id="WORKSPACE-UUID" data-position="left" async></script>
   data-position: "left" (default) or "right". Visitor hears a soft
   notification tone when an agent replies (mute toggle in panel;
   autoplay-safe — sound only after the visitor interacts).
   If the workspace has not enabled chat with a named answerer, the
   widget renders nothing. It never claims a human is online. */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var workspaceId = script.getAttribute('data-workspace-id');
  if (!workspaceId) return;
  var side = script.getAttribute('data-position') === 'right' ? 'right' : 'left';
  var muted = false;
  try { muted = localStorage.getItem('prospect-os-chat-muted') === '1'; } catch (e) {}
  function playTone() {
    if (muted) return;
    try {
      var toneUrl = new URL(script.src).origin + '/sounds/notification.mp3.b64';
      var play = function (url) {
        var audio = new Audio(url);
        audio.volume = 0.7;
        var played = audio.play();
        if (played && played.catch) played.catch(function () {});
      };
      if (window.__prospectToneUrl) { play(window.__prospectToneUrl); return; }
      fetch(toneUrl).then(function (r) { return r.text(); }).then(function (encoded) {
        var binary = atob(encoded.replace(/\s/g, ''));
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        window.__prospectToneUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
        play(window.__prospectToneUrl);
      }).catch(function () {});
    } catch (e) { /* sound is best-effort */ }
  }
  var origin = new URL(script.src).origin;
  var api = origin + '/api/live-chat/public';
  var conversationId = null;
  var lastSeen = null;
  var pollTimer = null;

  function el(tag, style, text) {
    var node = document.createElement(tag);
    if (style) node.setAttribute('style', style);
    if (text) node.textContent = text;
    return node;
  }

  fetch(api + '?workspaceId=' + encodeURIComponent(workspaceId))
    .then(function (r) { return r.json(); })
    .then(function (config) {
      if (!config.enabled) return; // disabled: show nothing at all
      render(config);
    })
    .catch(function () { /* stay silent if unreachable */ });

  function render(config) {
    var button = el('button',
      'position:fixed;' + side + ':20px;bottom:20px;z-index:99999;padding:12px 18px;border:0;border-radius:999px;' +
      'background:#ea580c;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.25)',
      'Chat with us');
    var panel = el('div',
      'position:fixed;' + side + ':20px;bottom:76px;z-index:99999;width:min(340px,calc(100vw - 40px));display:none;' +
      'flex-direction:column;gap:8px;padding:14px;border-radius:16px;background:#fff;color:#111827;' +
      'font:14px system-ui,sans-serif;box-shadow:0 16px 48px rgba(0,0,0,.3)');
    var title = el('strong', null, config.workspaceName || 'Chat');
    var note = el('div', 'color:#6b7280;font-size:12px', config.message || '');
    var log = el('div', 'display:flex;flex-direction:column;gap:6px;max-height:260px;overflow-y:auto');
    var name = el('input', 'padding:8px;border:1px solid #d1d5db;border-radius:8px');
    name.placeholder = 'Your name (optional)';
    var email = el('input', 'padding:8px;border:1px solid #d1d5db;border-radius:8px');
    email.placeholder = 'Email for a reply if we miss you (optional)';
    email.type = 'email';
    var input = el('textarea', 'padding:8px;border:1px solid #d1d5db;border-radius:8px;resize:vertical');
    input.placeholder = 'Write your message…';
    input.rows = 3;
    var send = el('button',
      'padding:10px;border:0;border-radius:8px;background:#ea580c;color:#fff;font-weight:600;cursor:pointer',
      'Send message');
    var consentLabel = el('label', 'display:flex;gap:6px;align-items:flex-start;font-size:12px;color:#4b5563');
    var consent = el('input'); consent.type = 'checkbox';
    consentLabel.append(consent, document.createTextNode('I agree to be contacted about this enquiry.'));
    var mute = el('button', 'align-self:flex-end;border:0;background:none;color:#6b7280;font-size:12px;cursor:pointer;padding:0',
      muted ? 'Sound: off' : 'Sound: on');
    mute.type = 'button';
    mute.onclick = function () {
      muted = !muted;
      mute.textContent = muted ? 'Sound: off' : 'Sound: on';
      try { localStorage.setItem('prospect-os-chat-muted', muted ? '1' : '0'); } catch (e) {}
      if (!muted) playTone();
    };
    panel.append(title, mute, note, log, name, email, input, consentLabel, send);
    document.body.append(button, panel);

    button.onclick = function () {
      var open = panel.style.display !== 'none';
      panel.style.display = open ? 'none' : 'flex';
      if (!open) { button.textContent = 'Chat with us'; if (conversationId) poll(); }
    };

    function addMessage(sender, body) {
      var bubble = el('div',
        'padding:8px 10px;border-radius:10px;max-width:85%;white-space:pre-wrap;' +
        (sender === 'visitor'
          ? 'align-self:flex-end;background:#ea580c;color:#fff'
          : sender === 'system'
            ? 'align-self:center;background:#f3f4f6;color:#6b7280;font-size:12px;text-align:center'
            : 'align-self:flex-start;background:#eef2ff'),
        body);
      log.appendChild(bubble);
      log.scrollTop = log.scrollHeight;
    }

    function poll() {
      if (!conversationId) return;
      var url = api + '?workspaceId=' + encodeURIComponent(workspaceId) +
        '&conversationId=' + encodeURIComponent(conversationId) +
        (lastSeen ? '&since=' + encodeURIComponent(lastSeen) : '');
      fetch(url).then(function (r) { return r.json(); }).then(function (data) {
        (data.messages || []).forEach(function (m) {
          if (m.sender !== 'visitor') { addMessage(m.sender, m.body); if (m.sender === 'agent') {
              playTone();
              if (panel.style.display === 'none') button.textContent = 'Chat with us (1 new)';
            } }
          lastSeen = m.created_at;
        });
        if (data.status === 'closed') {
          clearInterval(pollTimer);
          note.textContent = 'This conversation is closed.';
          send.disabled = true;
        }
      }).catch(function () { /* retry on next poll */ });
    }

    send.onclick = function () {
      var body = input.value.trim();
      if (!body) return;
      if (!conversationId && !consent.checked) {
        note.textContent = 'Please tick the consent box so we can reply to you.';
        return;
      }
      send.disabled = true;
      fetch(api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: workspaceId,
          conversationId: conversationId,
          name: name.value.trim() || undefined,
          email: email.value.trim() || undefined,
          body: body,
        }),
      }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
        .then(function (result) {
          if (!result.ok) { note.textContent = result.data.error || 'Message could not be sent.'; return; }
          addMessage('visitor', body);
          input.value = '';
          if (!conversationId) {
            conversationId = result.data.conversationId;
            if (result.data.message) note.textContent = result.data.message;
            pollTimer = setInterval(poll, 3000);
            poll();
          }
        })
        .catch(function () { note.textContent = 'Message could not be sent. Check your connection.'; })
        .finally(function () { send.disabled = false; });
    };
  }
})();
