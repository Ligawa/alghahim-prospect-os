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
import { mkdir, readdir, rm } from 'node:fs/promises'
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
    checkTimes: existing?.checkTimes ?? [],
  }
  sessions.set(key, entry)

  const sock = makeWASocket({
    version, auth: state, logger, printQRInTerminal: false,
    // No message store: retry receipts ask for the original message, and
    // Baileys crashes if getMessage is missing/throws. Returning undefined
    // tells it the message is unavailable instead of taking the worker down.
    getMessage: async () => undefined,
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

  sock.ev.on('chats.upsert', (chats) => {
    for (const chat of chats) {
      if (!chat.id?.endsWith('@s.whatsapp.net')) continue // one-to-one only, no groups/broadcast
      entry.chats.set(chat.id, {
        jid: chat.id,
        name: chat.name ?? null,
        phone: chat.id.split('@')[0],
        lastMessageAt: chat.conversationTimestamp
          ? new Date(Number(chat.conversationTimestamp) * 1000).toISOString() : null,
        unreadCount: chat.unreadCount ?? 0,
      })
    }
  })

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      const chatJid = msg.key?.remoteJid
      if (!chatJid?.endsWith('@s.whatsapp.net')) continue
      const body = textOf(msg.message)
      if (!body) continue
      const record = {
        id: msg.key.id,
        chatJid,
        fromMe: Boolean(msg.key.fromMe),
        body,
        sentAt: new Date(Number(msg.messageTimestamp ?? Date.now() / 1000) * 1000).toISOString(),
      }
      const list = entry.messages.get(chatJid) ?? []
      if (!list.some((m) => m.id === record.id)) list.push(record)
      entry.messages.set(chatJid, list.slice(-200))
      if (!entry.chats.has(chatJid)) {
        entry.chats.set(chatJid, {
          jid: chatJid, name: msg.pushName ?? null, phone: chatJid.split('@')[0],
          lastMessageAt: record.sentAt, unreadCount: record.fromMe ? 0 : 1,
        })
      }
      await notify(key, { type: 'message', message: record })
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
    chats: entry.status === 'connected'
      ? [...entry.chats.values()]
        .map((chat) => {
          const msgs = entry.messages.get(chat.jid) ?? []
          const last = msgs[msgs.length - 1]
          return { ...chat, lastMessage: last ? `${last.fromMe ? 'You: ' : ''}${last.body}` : null }
        })
        .sort((a, b) => String(b.lastMessageAt).localeCompare(String(a.lastMessageAt)))
      : [],
  }
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

const server = createServer(async (req, res) => {
  if ((req.headers.authorization ?? '') !== `Bearer ${SECRET}`) return json(res, 401, { error: 'Unauthorized' })
  const url = new URL(req.url, 'http://worker')
  const match = /^\/sessions\/([^/]+)(\/(connect|disconnect|send|messages|check))?$/.exec(url.pathname)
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
      return json(res, 200, { messages: entry?.messages.get(chatJid) ?? [] })
    }
    if (req.method === 'POST' && action === 'connect') {
      const entry = await startSession(key)
      return json(res, 200, publicStatus(entry))
    }
    if (req.method === 'POST' && action === 'disconnect') {
      const entry = sessions.get(key)
      if (entry) {
        entry.status = 'disconnected'
        await entry.sock?.logout().catch(() => {})
        entry.sock?.end?.(undefined)
        sessions.delete(key)
      }
      await rm(sessionDir(key), { recursive: true, force: true }).catch(() => {})
      await notify(key, { type: 'status', status: 'disconnected', phone: null })
      return json(res, 200, { ok: true, status: 'disconnected' })
    }
    if (req.method === 'POST' && action === 'send') {
      // ONE manual message to ONE person. No lists, no templates, no schedule.
      const entry = sessions.get(key)
      if (!entry || entry.status !== 'connected') return json(res, 409, { error: 'WhatsApp is not connected' })
      const phone = String(body.phone ?? '').replace(/[^\d]/g, '')
      const text = String(body.body ?? '').trim()
      if (phone.length < 9 || phone.length > 15 || !text || text.length > 4096) {
        return json(res, 400, { error: 'Invalid phone or message' })
      }
      const sent = await entry.sock.sendMessage(`${phone}@s.whatsapp.net`, { text })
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
