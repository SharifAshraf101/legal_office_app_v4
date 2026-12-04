import { NextRequest, NextResponse } from 'next/server';
import { bearerToken, secretEquals } from '@/lib/serverAuth';
import { isKnownClient, loadOfficeClients } from '@/lib/whatsappBot';

export const runtime = 'nodejs';
export const maxDuration = 30;

/**
 * The intake conversation's way of answering a sender who is not a client.
 *
 * The conversation itself runs outside this app (a Make scenario fed by the
 * WhatsApp webhook). Its replies come back through here, not straight to Meta,
 * for two reasons: the office's WhatsApp credentials stay on this server, and
 * the reply is written to the office's message log — so the office sees what
 * the sender was told.
 *
 * The caller presents the same shared secret the webhook sends it
 * (PROSPECT_WEBHOOK_SECRET). A known client is never answered from here: that
 * conversation belongs to the office and its own client bot.
 */
const WORKER_URL =
  process.env.NEXT_PUBLIC_WORKER_URL || 'https://legal-office-api-v4.sharifashraf.workers.dev';
const APP_TOKEN = process.env.APP_TOKEN || process.env.NEXT_PUBLIC_APP_TOKEN || '';
const PROSPECT_WEBHOOK_SECRET = process.env.PROSPECT_WEBHOOK_SECRET || '';

export async function POST(req: NextRequest) {
  // Fail closed: unset means nobody may send, not "an empty secret matches".
  const token = bearerToken(req);
  if (!PROSPECT_WEBHOOK_SECRET || !token || !secretEquals(token, PROSPECT_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!APP_TOKEN) {
    return NextResponse.json({ error: 'server is not configured' }, { status: 500 });
  }

  let body: { to?: unknown; message?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const to = String(body.to ?? '').replace(/\D/g, '');
  const message = String(body.message ?? '').trim().slice(0, 4000);
  if (to.length < 8 || !message) {
    return NextResponse.json({ error: 'Missing recipient or message' }, { status: 400 });
  }

  // An empty list means the lookup failed — then it is not known that the
  // recipient is not a client, and nothing is sent.
  const clients = await loadOfficeClients(WORKER_URL, APP_TOKEN);
  if (!clients.length) {
    return NextResponse.json({ error: 'Could not verify the recipient' }, { status: 503 });
  }
  if (isKnownClient(clients, to)) {
    return NextResponse.json({ error: 'Recipient is a client of the office' }, { status: 409 });
  }

  // Through the office's own send route: it sends via Meta and logs the message.
  const fwdHost =
    req.headers.get('x-forwarded-host') || req.headers.get('host') || new URL(req.url).host;
  const fwdProto = (req.headers.get('x-forwarded-proto') || 'https').split(',')[0].trim();
  const selfBase = (
    process.env.SELF_BASE_URL ||
    (process.env.VERCEL
      ? `${fwdProto}://${fwdHost}`
      : `http://127.0.0.1:${process.env.PORT || 3000}`)
  ).replace(/\/$/, '');

  try {
    const res = await fetch(`${selfBase}/api/whatsapp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${APP_TOKEN}` },
      // autoInvite:false — a non-client is never handed the client-bot link.
      body: JSON.stringify({ to, message, autoInvite: false }),
    });
    if (!res.ok) {
      console.error('[WhatsApp prospect-reply] send answered', res.status);
      return NextResponse.json({ error: 'WhatsApp send failed' }, { status: 502 });
    }
    return NextResponse.json({ status: 'sent' });
  } catch (e) {
    console.error('[WhatsApp prospect-reply] send failed:', e);
    return NextResponse.json({ error: 'WhatsApp send failed' }, { status: 502 });
  }
}
