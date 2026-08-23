import { createServer } from 'node:http';

const port = Number(process.env.CONTROLLED_SLACK_PORT || 4020);
const sequence = (process.env.CONTROLLED_SLACK_SEQUENCE || 'success')
  .split(',')
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);
let calls = 0;
let postedMessages = 0;

const server = createServer((request, response) => {
  if (request.method !== 'POST' || request.url !== '/api/chat.postMessage') {
    response.writeHead(404).end();
    return;
  }

  let body = '';
  request.setEncoding('utf8');
  request.on('data', (chunk) => {
    body += chunk;
  });
  request.on('end', () => {
    calls += 1;
    const outcome = sequence[calls - 1] || sequence.at(-1) || 'success';
    const payload = JSON.parse(body);
    const messageId = `controlled-${calls}.000001`;
    if (['success', 'timeout', '503'].includes(outcome)) postedMessages += 1;
    console.log(JSON.stringify({ calls, outcome, postedMessages, channel: payload.channel }));

    if (outcome === 'timeout') return;
    if (outcome === '429') {
      response.writeHead(429, { 'content-type': 'application/json', 'retry-after': '0' });
      response.end(JSON.stringify({ ok: false, error: 'ratelimited' }));
      return;
    }
    if (outcome === 'auth') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: false, error: 'invalid_auth' }));
      return;
    }
    if (outcome === '503') {
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: false, error: 'service_unavailable' }));
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, ts: messageId }));
  });
});

server.listen(port, '0.0.0.0', () => console.log(`controlled Slack provider listening on ${port}`));
