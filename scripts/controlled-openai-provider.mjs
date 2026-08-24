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

const validFollowUp = {
  subject: 'Re: Your automation enquiry',
  body: 'Thanks for sharing the details of your automation enquiry. We can review the requested scope and discuss the next steps with you.',
};

function requestScenario(requestBody) {
  const text = JSON.stringify(requestBody.messages ?? []).toLowerCase();
  if (text.includes('redwood.example')) return 'low-fit';
  if (text.includes('atlas.example')) return 'qualified';
  if (text.includes('beacon.example')) return 'needs-review';
  if (text.includes('[demo-low-fit]')) return 'low-fit';
  if (text.includes('[demo-qualified]')) return 'qualified';
  if (text.includes('[demo-needs-review]')) return 'needs-review';
  return 'hot';
}

function interpretationForScenario(scenario) {
  if (scenario === 'low-fit') {
    return {
      ...validInterpretation,
      serviceMatch: 'LOW',
      buyingIntent: 'LOW',
      problemClarity: 'LOW',
      urgency: 'LOW',
      decisionMakerSignal: 'LOW',
      requestSummary: 'A non-commercial student assignment.',
      explicitBudgetText: null,
      explicitTimelineText: null,
      explicitServiceText: 'student assignment',
      redFlags: ['POSSIBLE_NON_SALES_REQUEST'],
    };
  }
  if (scenario === 'qualified') {
    return {
      ...validInterpretation,
      serviceMatch: 'MEDIUM',
      buyingIntent: 'MEDIUM',
      urgency: 'MEDIUM',
      requestSummary: 'A clear but moderate-priority automation request.',
    };
  }
  if (scenario === 'needs-review') {
    return {
      ...validInterpretation,
      confidence: 0.5,
      requestSummary: 'The business request needs human review because confidence is limited.',
    };
  }
  return validInterpretation;
}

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
    const requestBody = JSON.parse(body);
    const isFollowUp = requestBody.response_format?.json_schema?.name === 'lead_follow_up_draft';
    const scenario = requestScenario(requestBody);
    console.log(JSON.stringify({ calls, outcome, model: requestBody.model, isFollowUp, scenario }));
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
        : JSON.stringify(isFollowUp ? validFollowUp : interpretationForScenario(scenario));
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
});

server.listen(port, '0.0.0.0', () => console.log(`controlled provider listening on ${port}`));
