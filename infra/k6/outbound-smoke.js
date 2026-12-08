import http from 'k6/http';
import { check } from 'k6';

export const options = {
  scenarios: {
    outbound_burst: {
      executor: 'constant-vus',
      vus: 10,
      duration: '15s',
    },
  },
  thresholds: {
    http_req_duration: ['p(99)<50'],
    http_req_failed: ['rate<0.01'],
  },
};

const API_BASE_URL = (__ENV.API_BASE_URL || 'http://localhost:3333').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || '';
const SESSION_ID = __ENV.SESSION_ID || '';
const RECIPIENT = __ENV.TO_PHONE || '+33612345678';

function uuidv4() {
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export default function () {
  const res = http.post(
    `${API_BASE_URL}/api/v1/messages`,
    JSON.stringify({
      sessionId: SESSION_ID,
      to: RECIPIENT,
      payload: {
        type: 'text',
        text: `k6 bench ${__VU}-${__ITER}`,
      },
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
        'Idempotency-Key': uuidv4(),
      },
    }
  );

  check(res, {
    'status is 202 Accepted': (r) => r.status === 202,
  });
}
