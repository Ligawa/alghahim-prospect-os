/* Prospect OS ticket widget: customers create support tickets from
   your website. Paste:
   <script src="https://YOUR-PROSPECT-OS/ticket-widget.js"
           data-workspace-id="WORKSPACE-UUID" data-position="right" async></script>
   Tickets land in the workspace Support queue. Mandatory consent,
   honeypot + server rate limit guard against spam. */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var workspaceId = script.getAttribute('data-workspace-id');
  if (!workspaceId) return;
  var side = script.getAttribute('data-position') === 'left' ? 'left' : 'right';
  var origin = new URL(script.src).origin;
  var api = origin + '/api/tickets/public';

  function el(tag, style, text) {
    var node = document.createElement(tag);
    if (style) node.setAttribute('style', style);
    if (text) node.textContent = text;
    return node;
  }
  var field = 'padding:9px;border:1px solid #d1d5db;border-radius:8px;font:14px system-ui,sans-serif;width:100%;box-sizing:border-box';

  var button = el('button',
    'position:fixed;' + side + ':20px;bottom:20px;z-index:99999;padding:12px 18px;border:0;border-radius:999px;' +
    'background:#ea580c;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.25)',
    'Create a ticket');
  var panel = el('div',
    'position:fixed;' + side + ':20px;bottom:76px;z-index:99999;width:min(340px,calc(100vw - 40px));display:none;' +
    'flex-direction:column;gap:8px;padding:14px;border-radius:16px;background:#fff;color:#111827;' +
    'font:14px system-ui,sans-serif;box-shadow:0 16px 48px rgba(0,0,0,.3)');
  var title = el('strong', null, 'Create a support ticket');
  var note = el('div', 'color:#6b7280;font-size:12px', 'We reply to your email address.');
  var name = el('input', field); name.placeholder = 'Your name';
  var email = el('input', field); email.placeholder = 'Email'; email.type = 'email';
  var subject = el('input', field); subject.placeholder = 'Subject';
  var category = el('select', field);
  ['General', 'Billing', 'Technical', 'Account', 'Other'].forEach(function (c) {
    var option = el('option', null, c); option.value = c; category.appendChild(option);
  });
  var message = el('textarea', field); message.placeholder = 'How can we help?'; message.rows = 4;
  var honeypot = el('input', 'display:none'); honeypot.placeholder = 'Website'; honeypot.tabIndex = -1;
  var consentLabel = el('label', 'display:flex;gap:6px;align-items:flex-start;font-size:12px;color:#4b5563');
  var consent = el('input'); consent.type = 'checkbox';
  consentLabel.append(consent, document.createTextNode('I agree to be contacted about this support request.'));
  var send = el('button',
    'padding:10px;border:0;border-radius:8px;background:#ea580c;color:#fff;font-weight:600;cursor:pointer',
    'Create ticket');
  panel.append(title, note, name, email, subject, category, message, honeypot, consentLabel, send);
  document.body.append(button, panel);

  button.onclick = function () {
    panel.style.display = panel.style.display !== 'none' ? 'none' : 'flex';
  };

  send.onclick = function () {
    if (!consent.checked) { note.textContent = 'Please tick the consent box so we can reply to you.'; return; }
    send.disabled = true;
    fetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: workspaceId,
        source: 'embed',
        name: name.value.trim(),
        email: email.value.trim(),
        subject: subject.value.trim(),
        category: category.value,
        message: message.value.trim(),
        consent: true,
        website: honeypot.value,
      }),
    }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
      .then(function (result) {
        if (!result.ok) { note.textContent = result.data.error || 'Ticket could not be created.'; return; }
        panel.replaceChildren(
          el('strong', null, 'Ticket received'),
          el('div', 'color:#4b5563', result.data.message || 'Thank you. We will reply to your email.'),
        );
      })
      .catch(function () { note.textContent = 'Ticket could not be created. Check your connection.'; })
      .finally(function () { send.disabled = false; });
  };
})();
