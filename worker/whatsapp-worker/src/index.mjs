/**
 * Prospect OS WhatsApp worker — manual inbox only.
 *
 * Holds ONE linked-device session per workspace (`workspace:${workspaceId}`) —
 * the shared channel — using Baileys (WhatsApp Web protocol). A workspace
 * manager pairs it by scanning a QR code, exactly
 * like WhatsApp Web. The worker exposes a tiny bearer-authenticated HTTP API
 * used only by the Prospect OS server:
 *
 *   GET  /sessions/:key                 status (+ QR while pairing, chats when connected)
 *   GET  /sessions/:key/messages?chatJid=...
 *   POST /sessions/:key/connect         start pairing
 *   POST /sessions/:key/disconnect      log out + wipe session
 *   POST /sessions/:key/send            { phone, body } — ONE manual message
 *   POST /sessions/:key/read            { chatJid } — mark one chat read (unread=0)
 *   POST /sessions/:key/check           { phone } — is ONE number on WhatsApp?
 *                                       (manual, paced; no bulk checking)
 *
 * There are deliberately NO bulk, broadcast, template, scheduled or
 * automated-reply endpoints. Inbound messages are forwarded to Prospect OS
 * for display in the inbox; nothing auto-replies.
 *
 * Risk: linked-device clients are unofficial. WhatsApp may restrict/ban
 * numbers. Manual one-to-one use lowers, not removes, that risk.
 *
 * Env:
 *   PORT                    default 8787
 *   WORKER_SECRET           shared secret with Prospect OS (required)
 *   PROSPECT_OS_WEBHOOK_URL e.g. https://prospect.alghahim.co.ke/api/integrations/whatsapp/webhook
 *   SESSION_DIR             default ./sessions (persist this volume!)
 */
import { createServer } from 'node:http'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import pino from 'pino'
import QRCode from 'qrcode'
import makeWASocket, {
  DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState,
} from '@whiskeysockets/baileys'

const PORT = Number(process.env.PORT ?? 8787)
const SECRET = process.env.WORKER_SECRET
const WEBHOOK_URL = process.env.PROSPECT_OS_WEBHOOK_URL
const SESSION_DIR = process.env.SESSION_DIR ?? './sessions'
if (!SECRET) { console.error('WORKER_SECRET is required'); process.exit(1) }

const logger = pino({ level: process.env.LOG_LEVEL ?? 'warn' })

// Baileys can throw asynchronously outside request handlers (e.g. failed
// message-retry lookups). Log and keep the worker alive: a crash here takes
// every workspace's WhatsApp channel down with it.
process.on('unhandledRejection', (error) => {
  logger.error({ err: error }, 'unhandledRejection (worker kept alive)')
})
process.on('uncaughtException', (error) => {
  logger.error({ err: error }, 'uncaughtException (worker kept alive)')
})
/** key -> { sock, status, qrDataUrl, phone, chats: Map, messages: Map<chatJid, []> } */
const sessions = new Map()

async function notify(sessionKey, payload) {
  if (!WEBHOOK_URL) return
  try {
    await fetch(WEBHOOK_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionKey, ...payload }),
      signal: AbortSignal.timeout(10_000),
    })
  } catch { /* inbox display is best-effort; live state stays on the worker */ }
}

function sessionDir(key) {
  return path.join(SESSION_DIR, Buffer.from(key).toString('base64url'))
}

function textOf(message) {
  return message?.conversation
    ?? message?.extendedTextMessage?.text
    ?? message?.imageMessage?.caption
    ?? message?.videoMessage?.caption
    ?? ''
}

const MAX_MESSAGES_PER_CHAT = 500
function isUserJid(jid) {
  return typeof jid === 'string' && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'))
}
function tsToIso(ts) {
  const n = Number(ts)
  return n > 0 ? new Date(n * 1000).toISOString() : null
}
function storePath(key) { return path.join(sessionDir(key), 'store.json') }

async function loadStore(key, entry) {
  try {
    const data = JSON.parse(await readFile(storePath(key), 'utf8'))
    for (const c of data.contacts ?? []) if (isUserJid(c.jid)) entry.contacts.set(c.jid, c)
    for (const c of data.chats ?? []) if (isUserJid(c.jid)) entry.chats.set(c.jid, c)
    for (const [jid, msgs] of Object.entries(data.messages ?? {})) {
      if (!isUserJid(jid) || !Array.isArray(msgs)) continue
      const seen = new Set(); const list = []
      for (const m of msgs) { if (m?.id && !seen.has(m.id)) { seen.add(m.id); list.push(m) } }
      list.sort((a,b)=>String(a.sentAt).localeCompare(String(b.sentAt)))
      entry.messages.set(jid, list.slice(-MAX_MESSAGES_PER_CHAT))
    }
  } catch { /* first pairing: no store yet */ }
}
function scheduleSave(key, entry) {
  if (entry.wiped || entry.saveTimer) return
  entry.saveTimer = setTimeout(async () => {
    entry.saveTimer = null
    if (entry.wiped) return
    try {
      await mkdir(sessionDir(key), { recursive: true })
      const tmp = `${storePath(key)}.tmp`
      await writeFile(tmp, JSON.stringify({
        chats: [...entry.chats.values()],
        contacts: [...entry.contacts.values()],
        messages: Object.fromEntries(entry.messages),
      }))
      await rename(tmp, storePath(key))
    } catch (e) { logger.warn({ err: e }, 'whatsapp store save failed') }
  }, 500)
  entry.saveTimer.unref?.()
}
function contactName(entry, jid) {
  const c = entry.contacts.get(jid)
  return c?.name || c?.notify || c?.verifiedName || null
}
function upsertChat(key, entry, chat) {
  const jid = chat?.id ?? chat?.jid
  if (!isUserJid(jid)) return
  const prev = entry.chats.get(jid) ?? {}
  const lastAt = tsToIso(chat.conversationTimestamp) ?? prev.lastMessageAt ?? null
  entry.chats.set(jid, {
    jid,
    name: chat.name ?? prev.name ?? contactName(entry, jid),
    phone: jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : (prev.phone ?? null),
    lastMessageAt: lastAt,
    unreadCount: typeof chat.unreadCount === 'number' ? Math.max(0, chat.unreadCount) : (prev.unreadCount ?? 0),
  })
  scheduleSave(key, entry)
}
function upsertContact(key, entry, contact) {
  const jid = contact?.id ?? contact?.jid
  if (!isUserJid(jid)) return
  const prev = entry.contacts.get(jid) ?? {}
  entry.contacts.set(jid, { ...prev, jid,
    name: contact.name ?? prev.name ?? null,
    notify: contact.notify ?? prev.notify ?? null,
    verifiedName: contact.verifiedName ?? prev.verifiedName ?? null })
  const chat = entry.chats.get(jid)
  if (chat && !chat.name) chat.name = contactName(entry, jid)
  scheduleSave(key, entry)
}
function addMessage(key, entry, msg, { countUnread = false } = {}) {
  const chatJid = msg?.key?.remoteJid
  if (!isUserJid(chatJid) || !msg.key?.id) return null
  const body = textOf(msg.message)
  if (!body) return null
  const record = { id: msg.key.id, chatJid, fromMe: Boolean(msg.key.fromMe), body,
    sentAt: tsToIso(msg.messageTimestamp) ?? new Date().toISOString() }
  const list = entry.messages.get(chatJid) ?? []
  const isNew = !list.some((m) => m.id === record.id)
  if (isNew) {
    list.push(record)
    list.sort((a,b)=>String(a.sentAt).localeCompare(String(b.sentAt)))
    entry.messages.set(chatJid, list.slice(-MAX_MESSAGES_PER_CHAT))
  }
  const prev = entry.chats.get(chatJid)
  entry.chats.set(chatJid, {
    jid: chatJid,
    name: prev?.name ?? (!record.fromMe ? (msg.pushName ?? contactName(entry, chatJid)) : contactName(entry, chatJid)),
    phone: chatJid.endsWith('@s.whatsapp.net') ? chatJid.split('@')[0] : (prev?.phone ?? null),
    lastMessageAt: !prev?.lastMessageAt || record.sentAt > prev.lastMessageAt ? record.sentAt : prev.lastMessageAt,
    // Live incoming messages increment unread; history sync and own
    // sends do not. Opening the chat marks it read (POST .../read).
    unreadCount: (prev?.unreadCount ?? 0) + (countUnread && isNew && !record.fromMe ? 1 : 0),
  })
  scheduleSave(key, entry)
  return record
}

async function startSession(key) {
  const existing = sessions.get(key)
  if (existing && existing.status !== 'disconnected' && existing.status !== 'logged_out') return existing

  const dir = sessionDir(key)
  await mkdir(dir, { recursive: true })
  const { state, saveCreds } = await useMultiFileAuthState(dir)
  const { version } = await fetchLatestBaileysVersion()
  const entry = {
    sock: null, status: 'connecting', qrDataUrl: null, phone: null,
    chats: existing?.chats ?? new Map(), messages: existing?.messages ?? new Map(),
    contacts: existing?.contacts ?? new Map(), saveTimer: null,
    checkTimes: existing?.checkTimes ?? [],
  }
  sessions.set(key, entry)
  if (!existing) await loadStore(key, entry)

  const sock = makeWASocket({
    version, auth: state, logger, printQRInTerminal: false,
    // No message store: retry receipts ask for the original message, and
    // Baileys crashes if getMessage is missing/throws. Returning undefined
    // tells it the message is unavailable instead of taking the worker down.
    syncFullHistory: true,
    markOnlineOnConnect: false,
    getMessage: async (key_) => {
      const list = entry.messages.get(key_?.remoteJid) ?? []
      const found = list.find((m) => m.id === key_?.id)
      return found ? { conversation: found.body } : undefined
    },
  })
  entry.sock = sock
  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      entry.status = 'awaiting_qr'
      entry.qrDataUrl = await QRCode.toDataURL(qr).catch(() => null)
    }
    if (connection === 'open') {
      entry.status = 'connected'
      entry.qrDataUrl = null
      entry.phone = sock.user?.id?.split(':')[0]?.split('@')[0] ?? null
      await notify(key, { type: 'status', status: 'connected', phone: entry.phone })
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        entry.wiped = true
        if (entry.saveTimer) { clearTimeout(entry.saveTimer); entry.saveTimer = null }
        entry.status = 'logged_out'
        entry.qrDataUrl = null
        await rm(dir, { recursive: true, force: true }).catch(() => {})
        await notify(key, { type: 'status', status: 'logged_out', phone: null })
      } else if (entry.status !== 'disconnected') {
        // Transient drop: mark disconnected (not 'connecting') so the
        // startSession guard lets the timer build a fresh socket — with
        // 'connecting' it returned this dead entry and no QR reappeared.
        entry.status = 'disconnected'
        entry.sock = null
        entry.qrDataUrl = null
        setTimeout(() => {
          if (sessions.get(key) === entry && entry.status === 'disconnected') {
            startSession(key).catch(() => {})
          }
        }, 3000)
      }
    }
  })

  // History sync: without these, a freshly linked device shows no chats.
  sock.ev.on('messaging-history.set', ({ chats = [], contacts = [], messages = [] }) => {
    for (const c of contacts) upsertContact(key, entry, c)
    for (const c of chats) upsertChat(key, entry, c)
    for (const m of messages) addMessage(key, entry, m)
    logger.info({ chats: entry.chats.size }, 'whatsapp history synced')
    scheduleSave(key, entry)
  })
  sock.ev.on('chats.set', ({ chats = [] }) => { for (const c of chats) upsertChat(key, entry, c) })
  sock.ev.on('chats.upsert', (chats) => { for (const c of chats) upsertChat(key, entry, c) })
  sock.ev.on('chats.update', (updates) => { for (const c of updates) upsertChat(key, entry, c) })
  sock.ev.on('chats.delete', (jids) => {
    for (const jid of jids) { entry.chats.delete(jid); entry.messages.delete(jid) }
    scheduleSave(key, entry)
  })
  sock.ev.on('contacts.set', ({ contacts = [] }) => { for (const c of contacts) upsertContact(key, entry, c) })
  sock.ev.on('contacts.upsert', (contacts) => { for (const c of contacts) upsertContact(key, entry, c) })
  sock.ev.on('contacts.update', (updates) => { for (const c of updates) upsertContact(key, entry, c) })
  sock.ev.on('messages.set', ({ messages = [] }) => { for (const m of messages) addMessage(key, entry, m) })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    for (const msg of messages) {
      const record = addMessage(key, entry, msg, { countUnread: type === 'notify' })
      if (record && type === 'notify') await notify(key, { type: 'message', message: record })
    }
  })

  return entry
}

function publicStatus(entry) {
  if (!entry) return { status: 'disconnected', chats: [] }
  return {
    status: entry.status,
    phone: entry.phone,
    qrDataUrl: entry.status === 'awaiting_qr' ? entry.qrDataUrl : null,
    chats: [...entry.chats.values()]
      .map((chat) => {
        const msgs = entry.messages.get(chat.jid) ?? []
        const last = msgs[msgs.length - 1]
        return { ...chat, name: chat.name ?? contactName(entry, chat.jid),
          lastMessageAt: chat.lastMessageAt ?? last?.sentAt ?? null,
          lastMessage: last ? `${last.fromMe ? 'You: ' : ''}${last.body}` : null }
      })
      .sort((a, b) => String(b.lastMessageAt ?? '').localeCompare(String(a.lastMessageAt ?? ''))),
  }
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload' })
  res.end(JSON.stringify(body))
}

const server = createServer(async (req, res) => {
  if ((req.headers.authorization ?? '') !== `Bearer ${SECRET}`) return json(res, 401, { error: 'Unauthorized' })
  const url = new URL(req.url, 'http://worker')
  const match = /^\/sessions\/([^/]+)(\/(connect|disconnect|send|messages|check|read))?$/.exec(url.pathname)
  if (!match) return json(res, 404, { error: 'Not found' })
  const key = decodeURIComponent(match[1])
  const action = match[3]

  let body = {}
  if (req.method === 'POST') {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
  }

  try {
    if (req.method === 'GET' && !action) return json(res, 200, publicStatus(sessions.get(key)))
    if (req.method === 'GET' && action === 'messages') {
      const entry = sessions.get(key)
      const chatJid = url.searchParams.get('chatJid') ?? ''
      return json(res, 200, { messages: [...(entry?.messages.get(chatJid) ?? [])].sort((a,b)=>String(a.sentAt).localeCompare(String(b.sentAt))) })
    }
    if (req.method === 'POST' && action === 'connect') {
      const entry = await startSession(key)
      return json(res, 200, publicStatus(entry))
    }
    if (req.method === 'POST' && action === 'disconnect') {
      const entry = sessions.get(key)
      if (entry) {
        entry.status = 'disconnected'
        // Cancel any pending store save first: a timer firing after the
        // rm below recreated store.json (chats/messages) post-disconnect.
        entry.wiped = true
        if (entry.saveTimer) { clearTimeout(entry.saveTimer); entry.saveTimer = null }
        sessions.delete(key)
        await entry.sock?.logout().catch(() => {})
        entry.sock?.end?.(undefined)
        entry.chats.clear(); entry.messages.clear(); entry.contacts.clear()
      }
      await rm(sessionDir(key), { recursive: true, force: true }).catch(() => {})
      await notify(key, { type: 'status', status: 'disconnected', phone: null })
      return json(res, 200, { ok: true, status: 'disconnected' })
    }
    if (req.method === 'POST' && action === 'read') {
      const entry = sessions.get(key)
      const chatJid = String(body.chatJid ?? '')
      if (!entry || !isUserJid(chatJid)) return json(res, 400, { error: 'Invalid chat' })
      const chat = entry.chats.get(chatJid)
      if (chat) { chat.unreadCount = 0; scheduleSave(key, entry) }
      // Best-effort read receipt for the latest incoming message.
      const msgs = entry.messages.get(chatJid) ?? []
      const lastIncoming = [...msgs].reverse().find((m) => !m.fromMe)
      if (entry.sock && lastIncoming) {
        await entry.sock.readMessages([{ remoteJid: chatJid, id: lastIncoming.id, fromMe: false }]).catch(() => {})
      }
      return json(res, 200, { ok: true, chatJid, unreadCount: 0 })
    }
    if (req.method === 'POST' && action === 'send') {
      // ONE manual message to ONE person. No lists, no templates, no schedule.
      const entry = sessions.get(key)
      if (!entry || entry.status !== 'connected') return json(res, 409, { error: 'WhatsApp is not connected' })
      const phone = String(body.phone ?? '').replace(/[^\d]/g, '')
      const chatJid = /^\d+@(s\.whatsapp\.net|lid)$/.test(String(body.chatJid ?? '')) ? String(body.chatJid) : null
      const text = String(body.body ?? '').trim()
      if ((!chatJid && (phone.length < 9 || phone.length > 15)) || !text || text.length > 4096) {
        return json(res, 400, { error: 'Invalid phone or message' })
      }
      // Resolve the recipient first: sending blind to `${phone}@s.whatsapp.net`
      // fails with bad-request for numbers WhatsApp now addresses by LID, and
      // silently "succeeds" nowhere for numbers not on WhatsApp at all.
      const phoneJid = `${phone}@s.whatsapp.net`
      let recipientJid = chatJid ?? phoneJid
      try {
        if (chatJid) throw new Error('chat JID supplied; skip phone resolve')
        const results = await entry.sock.onWhatsApp(phoneJid)
        const hit = Array.isArray(results) ? results.find((r) => r?.jid === phoneJid) ?? results[0] : null
        if (hit && hit.exists === false) {
          return json(res, 422, { error: 'This number is not on WhatsApp' })
        }
        // Prefer the LID/JID WhatsApp itself returned for this number.
        const resolved = hit?.lid ?? hit?.jid
        if (isUserJid(resolved)) recipientJid = resolved
      } catch (error) {
        logger.warn({ err: error }, 'onWhatsApp resolve failed; sending to phone JID')
      }
      let sent
      try {
        sent = await entry.sock.sendMessage(recipientJid, { text })
      } catch (error) {
        const code = error?.output?.statusCode ?? error?.statusCode
        const badRequest = code === 400 || /bad-request/i.test(String(error?.message ?? error))
        if (!badRequest) throw error
        // Stale/missing Signal session: force a fresh session assert, retry once.
        logger.warn({ err: error }, 'send bad-request; forcing assertSessions and retrying once')
        await entry.sock.assertSessions([recipientJid], true)
        sent = await entry.sock.sendMessage(recipientJid, { text })
      }
      if (sent?.key) addMessage(key, entry, { key: sent.key, message: { conversation: text }, messageTimestamp: Math.floor(Date.now()/1000) })
      return json(res, 200, { ok: true, messageId: sent?.key?.id ?? null })
    }
    if (req.method === 'POST' && action === 'check') {
      // ONE manual presence check for ONE number (Baileys onWhatsApp).
      // Paced here too as defence-in-depth: mass number probing is what
      // gets linked-device numbers restricted/banned. The app enforces
      // stricter per-workspace caps and caches results for 24h.
      const entry = sessions.get(key)
      if (!entry || entry.status !== 'connected') return json(res, 409, { error: 'WhatsApp is not connected' })
      const phone = String(body.phone ?? '').replace(/[^\d]/g, '')
      if (phone.length < 9 || phone.length > 15) return json(res, 400, { error: 'Invalid phone' })
      const now = Date.now()
      entry.checkTimes = entry.checkTimes.filter((t) => now - t < 60 * 60 * 1000)
      const last = entry.checkTimes[entry.checkTimes.length - 1]
      if ((last !== undefined && now - last < 5_000) || entry.checkTimes.length >= 60) {
        return json(res, 429, { error: 'Too many WhatsApp checks. Try again later.' })
      }
      entry.checkTimes.push(now)
      const jid = `${phone}@s.whatsapp.net`
      const results = await entry.sock.onWhatsApp(jid)
      const hit = Array.isArray(results) ? results.find((r) => r?.jid === jid) ?? results[0] : null
      if (!hit || typeof hit.exists !== 'boolean') {
        return json(res, 502, { error: 'WhatsApp check did not return a result' })
      }
      return json(res, 200, { ok: true, phone, exists: hit.exists })
    }
    return json(res, 404, { error: 'Not found' })
  } catch (error) {
    logger.error(error)
    return json(res, 500, { error: 'Worker error' })
  }
})

/**
 * On startup, resume every persisted session so a worker restart/redeploy
 * reconnects paired workspace numbers automatically instead of showing
 * "disconnected" until someone presses Connect again. Session dirs are
 * base64url(sessionKey); backup dirs (`.bak-…`) are skipped.
 */
async function restoreSessions() {
  let entries
  try {
    entries = await readdir(SESSION_DIR, { withFileTypes: true })
  } catch {
    return // no session dir yet: nothing paired, nothing to restore
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.includes('.bak-')) continue
    let key
    try {
      key = Buffer.from(entry.name, 'base64url').toString('utf8')
    } catch {
      continue
    }
    if (!key) continue
    logger.info({ sessionKey: key }, 'restoring persisted WhatsApp session')
    startSession(key).catch((error) => {
      logger.error({ err: error, sessionKey: key }, 'failed to restore WhatsApp session')
    })
  }
}

server.listen(PORT, () => {
  console.log(`whatsapp-worker listening on :${PORT}`)
  restoreSessions().catch((error) => logger.error({ err: error }, 'restoreSessions failed'))
})
