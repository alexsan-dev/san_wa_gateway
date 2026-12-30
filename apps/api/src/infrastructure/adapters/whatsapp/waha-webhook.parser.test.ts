import { describe, expect, it } from 'vitest';
import { computeHmac } from '../../crypto/secrets.js';
import { normalizeWahaJid, parseWahaInboundWebhook } from './waha-webhook.parser.js';

const WEBHOOK_SECRET = 'test-waha-webhook-secret-32chars!';

function signedHeaders(rawBody: string, algo: 'sha256' | 'sha512' = 'sha512') {
  return {
    'x-webhook-hmac': computeHmac(algo, WEBHOOK_SECRET, rawBody),
    'x-webhook-hmac-algorithm': algo,
  };
}

describe('WAHA GOWS webhook parser', () => {
  it('never fabricates @c.us for empty JIDs and normalizes s.whatsapp.net devices', () => {
    expect(normalizeWahaJid('')).toBe('');
    expect(normalizeWahaJid('   ')).toBe('');
    expect(normalizeWahaJid('+15550001234')).toBe('15550001234@c.us');
    expect(normalizeWahaJid('15550001234:4@s.whatsapp.net')).toBe('15550001234@c.us');
    expect(normalizeWahaJid('1999888777666@lid')).toBe('1999888777666@lid');
    expect(normalizeWahaJid('120363000000000001@g.us')).toBe('120363000000000001@g.us');
  });

  it('parses nested WAHA GOWS poll.vote payload and resolves @lid via SenderAlt', () => {
    const rawBody = JSON.stringify({
      event: 'poll.vote',
      session: 'default',
      engine: 'GOWS',
      payload: {
        poll: {
          id: 'true_1999888777666@lid_3EB0SYNTHETICPOLL01',
          from: 'me',
          to: '1999888777666@lid',
          fromMe: true,
          poll: { name: 'Confirm opt-in?', options: ['Yes, send my code', 'No'] },
        },
        vote: {
          id: 'false_1999888777666@lid_VOTE01',
          from: '1999888777666@lid',
          to: 'me',
          fromMe: false,
          selectedOptions: ['Yes, send my code'],
          timestamp: 1700000000,
        },
        _data: {
          Info: {
            ID: 'VOTE01',
            Chat: '1999888777666@lid',
            Sender: '1999888777666@lid',
            SenderAlt: '15550001234@s.whatsapp.net',
            IsGroup: false,
            IsFromMe: false,
          },
          Message: {
            pollUpdateMessage: {
              pollCreationMessageKey: { ID: '3EB0SYNTHETICPOLL01' },
            },
          },
        },
      },
    });

    const parsed = parseWahaInboundWebhook(WEBHOOK_SECRET, signedHeaders(rawBody), rawBody);
    expect(parsed.kind).toBe('poll.vote');
    if (parsed.kind === 'poll.vote') {
      expect(parsed.providerMsgId).toBe('false_1999888777666@lid_VOTE01');
      expect(parsed.pollProviderMsgId).toBe('true_1999888777666@lid_3EB0SYNTHETICPOLL01');
      expect(parsed.pollStanzaId).toBe('3EB0SYNTHETICPOLL01');
      expect(parsed.pollQuestion).toBe('Confirm opt-in?');
      expect(parsed.fromJid).toBe('15550001234@c.us');
      expect(parsed.selectedOptions).toEqual(['Yes, send my code']);
    }
  });

  it('preserves @lid and extracts pollStanzaId from poll.id when SenderAlt is absent', () => {
    const rawBody = JSON.stringify({
      event: 'poll.vote',
      session: 'default',
      payload: {
        poll: {
          id: 'true_1999888777666@lid_3EB0SYNTHETICPOLL02',
          poll: { name: 'Choose plan' },
        },
        vote: {
          id: 'false_1999888777666@lid_VOTE02',
          from: '1999888777666@lid',
          fromMe: false,
          selectedOptions: ['Starter'],
        },
      },
    });

    const parsed = parseWahaInboundWebhook(WEBHOOK_SECRET, signedHeaders(rawBody), rawBody);
    expect(parsed.kind).toBe('poll.vote');
    if (parsed.kind === 'poll.vote') {
      expect(parsed.fromJid).toBe('1999888777666@lid');
      expect(parsed.pollStanzaId).toBe('3EB0SYNTHETICPOLL02');
      expect(parsed.pollQuestion).toBe('Choose plan');
      expect(parsed.selectedOptions).toEqual(['Starter']);
    }
  });

  it('keeps backward compatibility with flat legacy poll.vote payload', () => {
    const rawBody = JSON.stringify({
      event: 'poll.vote',
      session: 'default',
      payload: {
        id: 'vote_legacy_1',
        from: '15550001234@c.us',
        pollProviderMsgId: 'waha_msg_42',
        vote: { selectedOptions: ['Business'] },
      },
    });

    const parsed = parseWahaInboundWebhook(
      WEBHOOK_SECRET,
      signedHeaders(rawBody, 'sha256'),
      rawBody
    );
    expect(parsed.kind).toBe('poll.vote');
    if (parsed.kind === 'poll.vote') {
      expect(parsed.providerMsgId).toBe('vote_legacy_1');
      expect(parsed.pollProviderMsgId).toBe('waha_msg_42');
      expect(parsed.fromJid).toBe('15550001234@c.us');
      expect(parsed.selectedOptions).toEqual(['Business']);
    }
  });

  it('resolves @lid message sender via SenderAlt with device suffix and preserves group JIDs', () => {
    const dmBody = JSON.stringify({
      event: 'message',
      session: 'default',
      payload: {
        id: 'false_1999888777666@lid_MSG_LID_01',
        from: '1999888777666@lid',
        fromMe: false,
        body: 'YES',
        _data: {
          Info: {
            ID: 'MSG_LID_01',
            Chat: '1999888777666@lid',
            SenderAlt: '15550001234:4@s.whatsapp.net',
            IsGroup: false,
            IsFromMe: false,
          },
        },
      },
    });
    const dm = parseWahaInboundWebhook(WEBHOOK_SECRET, signedHeaders(dmBody), dmBody);
    expect(dm.kind).toBe('message.inbound');
    if (dm.kind === 'message.inbound') {
      expect(dm.fromJid).toBe('15550001234@c.us');
      expect(dm.text).toBe('YES');
    }

    const grpBody = JSON.stringify({
      event: 'message',
      session: 'default',
      payload: {
        id: 'false_120363000000000001@g.us_MSG_GRP_01',
        from: '120363000000000001@g.us',
        fromMe: false,
        body: 'Hello team',
        _data: {
          Info: {
            ID: 'MSG_GRP_01',
            Chat: '120363000000000001@g.us',
            SenderAlt: '15550001234@s.whatsapp.net',
            IsGroup: true,
            IsFromMe: false,
          },
        },
      },
    });
    const grp = parseWahaInboundWebhook(WEBHOOK_SECRET, signedHeaders(grpBody), grpBody);
    expect(grp.kind).toBe('message.inbound');
    if (grp.kind === 'message.inbound') {
      expect(grp.fromJid).toBe('120363000000000001@g.us');
    }
  });

  it('ignores reactions, failed votes, fromMe echoes, status broadcasts, and newsletters', () => {
    const cases: Array<{ name: string; body: Record<string, unknown> }> = [
      {
        name: 'message.reaction',
        body: { event: 'message.reaction', session: 'default', payload: { id: 'REACT_01' } },
      },
      {
        name: 'poll.vote.failed',
        body: { event: 'poll.vote.failed', session: 'default', payload: { id: 'VOTE_FAIL' } },
      },
      {
        name: 'message fromMe',
        body: {
          event: 'message',
          session: 'default',
          payload: { id: 'SELF_01', from: '15550001234@c.us', fromMe: true, body: 'echo' },
        },
      },
      {
        name: 'poll.vote fromMe',
        body: {
          event: 'poll.vote',
          session: 'default',
          payload: {
            poll: { id: 'true_15550001234@c.us_3EB0SYNTHETICPOLL01' },
            vote: { id: 'SELF_VOTE_01', from: '15550001234@c.us', fromMe: true, selectedOptions: ['Yes'] },
          },
        },
      },
      {
        name: 'status@broadcast',
        body: {
          event: 'message',
          session: 'default',
          payload: { id: 'STATUS_01', from: 'status@broadcast', fromMe: false, body: 'story' },
        },
      },
      {
        name: 'newsletter',
        body: {
          event: 'message',
          session: 'default',
          payload: { id: 'NEWS_01', from: '120363000000000002@newsletter', fromMe: false, body: 'post' },
        },
      },
    ];

    for (const testCase of cases) {
      const rawBody = JSON.stringify(testCase.body);
      const parsed = parseWahaInboundWebhook(WEBHOOK_SECRET, signedHeaders(rawBody), rawBody);
      expect(parsed.kind, testCase.name).toBe('ignored');
    }
  });

  it('extracts eventTimestampMs on session.status from body timestamp (ms/s) and header fallback', () => {
    const msBody = JSON.stringify({
      event: 'session.status',
      session: 'default',
      timestamp: 1798650000123,
      payload: { status: 'WORKING', me: { id: '15550001234@c.us' } },
    });
    const parsedMs = parseWahaInboundWebhook(WEBHOOK_SECRET, signedHeaders(msBody), msBody);
    expect(parsedMs.kind).toBe('session.status');
    if (parsedMs.kind === 'session.status') {
      expect(parsedMs.status).toBe('active');
      expect(parsedMs.eventTimestampMs).toBe(1798650000123);
    }

    const secBody = JSON.stringify({
      event: 'session.status',
      session: 'default',
      payload: { status: 'STARTING', timestamp: 1798650001 },
    });
    const parsedSec = parseWahaInboundWebhook(WEBHOOK_SECRET, signedHeaders(secBody), secBody);
    expect(parsedSec.kind).toBe('session.status');
    if (parsedSec.kind === 'session.status') {
      expect(parsedSec.status).toBe('pairing');
      expect(parsedSec.eventTimestampMs).toBe(1798650001000);
    }

    const hdrBody = JSON.stringify({
      event: 'session.status',
      session: 'default',
      payload: { status: 'SCAN_QR_CODE' },
    });
    const parsedHdr = parseWahaInboundWebhook(
      WEBHOOK_SECRET,
      { ...signedHeaders(hdrBody), 'x-webhook-timestamp': '1798650002' },
      hdrBody
    );
    expect(parsedHdr.kind).toBe('session.status');
    if (parsedHdr.kind === 'session.status') {
      expect(parsedHdr.eventTimestampMs).toBe(1798650002000);
    }
  });
});
