import { connect } from '@tidbcloud/serverless';
import { NextResponse } from 'next/server';

const topics = ['Sales', 'Support', 'Security', 'Feedback', 'Careers', 'Meeting'];
const hits = new Map<string, number[]>();
const reply = (status: number, error?: string) => NextResponse.json({ error }, { status });

/** Best effort only: memory is per server instance. */
function limited(ip: string) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 600_000);
  hits.set(ip, [...recent, now]);
  return recent.length >= 5;
}

/** Saves the message to the contact_messages table. */
export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return reply(415, 'Send JSON.');
  const raw = await request.text();
  if (raw.length > 10_000) return reply(413, 'The message is too long.');
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) ?? {};
  } catch {
    return reply(400, 'The request could not be read.');
  }
  const text = (key: string) => String(body[key] ?? '').trim();
  if (text('website')) return reply(200); // bot trap
  const [name, email, company, topic, message] = [
    'name',
    'email',
    'company',
    'topic',
    'message',
  ].map(text) as [string, string, string, string, string];
  const valid =
    name &&
    name.length <= 100 &&
    company.length <= 100 &&
    email.length <= 200 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
    topics.includes(topic) &&
    message.length >= 10 &&
    message.length <= 4000;
  if (!valid) return reply(400, 'Check your name, email and message (at least 10 characters).');
  if (limited(request.headers.get('x-forwarded-for')?.split(',')[0] ?? 'local'))
    return reply(429, 'Too many messages. Try again later.');

  try {
    await connect({ url: process.env.DATABASE_URL }).execute(
      'INSERT INTO contact_messages (id, name, email, company, topic, message) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), name, email, company || null, topic, message],
    );
  } catch (error) {
    console.error('Contact message not saved', error instanceof Error ? error.name : error);
    return reply(503, 'The message was not saved. Try again later.');
  }
  return reply(200);
}
