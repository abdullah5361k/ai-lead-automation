import { createServer } from 'node:http';

const port = Number(process.env.CONTROLLED_PROVIDER_PORT || 4010);
const sequence = (process.env.CONTROLLED_PROVIDER_SEQUENCE || 'success')
  .split(',')
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);
let calls = 0;

const validInterpretation = {
  serviceMatch: 'HIGH',
  buyingIntent: 'HIGH',
  problemClarity: 'HIGH',
  urgency: 'MEDIUM',
  decisionMakerSignal: 'HIGH',
  requestSummary: 'Controlled provider qualification result.',
  explicitBudgetText: '$5,000',
  explicitTimelineText: 'within 4 weeks',
  explicitServiceText: 'AI automation',
  redFlags: [],
  confidence: 0.95,
};

const server = createServer((request, response) => {
  if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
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
    console.log(JSON.stringify({ calls, outcome, model: JSON.parse(body).model }));
    if (outcome === 'timeout') return;
    if (outcome === '503' || outcome === '500' || outcome === '429') {
      const status = Number(outcome);
      response.writeHead(status, { 'content-type': 'application/json', 'retry-after': '0' });
      response.end(JSON.stringify({ error: { message: `controlled ${status} failure` } }));
      return;
    }
    const content =
      outcome === 'schema-invalid'
        ? JSON.stringify({ invalid: true })
        : JSON.stringify(validInterpretation);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
});

server.listen(port, '0.0.0.0', () => console.log(`controlled provider listening on ${port}`));
