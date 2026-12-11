/* Prospect OS live chat widget (§3.4). Human-answered; no chatbot.
   Paste: <script src="https://YOUR-PROSPECT-OS/live-chat-widget.js"
                 data-workspace-id="WORKSPACE-UUID" async></script>
   If the workspace has not enabled chat with a named answerer, the
   widget renders nothing. It never claims a human is online. */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var workspaceId = script.getAttribute('data-workspace-id');
  if (!workspaceId) return;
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
      'position:fixed;right:20px;bottom:20px;z-index:99999;padding:12px 18px;border:0;border-radius:999px;' +
      'background:#111827;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.25)',
      'Chat with us');
    var panel = el('div',
      'position:fixed;right:20px;bottom:76px;z-index:99999;width:min(340px,calc(100vw - 40px));display:none;' +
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
      'padding:10px;border:0;border-radius:8px;background:#111827;color:#fff;font-weight:600;cursor:pointer',
      'Send message');
    panel.append(title, note, log, name, email, input, send);
    document.body.append(button, panel);

    button.onclick = function () {
      var open = panel.style.display !== 'none';
      panel.style.display = open ? 'none' : 'flex';
      if (!open && conversationId) poll();
    };

    function addMessage(sender, body) {
      var bubble = el('div',
        'padding:8px 10px;border-radius:10px;max-width:85%;white-space:pre-wrap;' +
        (sender === 'visitor'
          ? 'align-self:flex-end;background:#111827;color:#fff'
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
          if (m.sender !== 'visitor') addMessage(m.sender, m.body);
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
            pollTimer = setInterval(poll, 5000);
            poll();
          }
        })
        .catch(function () { note.textContent = 'Message could not be sent. Check your connection.'; })
        .finally(function () { send.disabled = false; });
    };
  }
})();
