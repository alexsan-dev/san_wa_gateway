import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';

export interface MockWahaSessionState {
  status: 'STOPPED' | 'STARTING' | 'SCAN_QR_CODE' | 'WORKING' | 'FAILED';
  qrRaw: string;
  phoneE164?: string;
  force463OnSend?: boolean;
  errorText?: string;
}

export interface RecordedWahaCall {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown>;
}

export class WahaLoopbackServer {
  private server: http.Server | null = null;
  private readonly sessions = new Map<string, MockWahaSessionState>();
  readonly calls: RecordedWahaCall[] = [];
  readonly sentMessages: Array<{ path: string; body: Record<string, unknown>; id: string }> = [];
  readonly typingEvents: Array<{ session: string; chatId: string }> = [];
  private msgSeq = 0;

  constructor(private readonly apiKey = 'dev_waha_key') {}

  get baseUrl(): string {
    if (!this.server) throw new Error('WahaLoopbackServer is not started');
    const addr = this.server.address() as AddressInfo;
    return `http://127.0.0.1:${addr.port}`;
  }

  setSessionState(name: string, patch: Partial<MockWahaSessionState>): void {
    const prev = this.sessions.get(name) ?? {
      status: 'STOPPED',
      qrRaw: `qr_payload_${name}_1`,
    };
    this.sessions.set(name, { ...prev, ...patch });
  }

  async start(port = 0): Promise<void> {
    if (this.server) return;
    this.server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    await new Promise<void>((resolve) => {
      this.server!.listen(port, '127.0.0.1', () => resolve());
    });
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    srv.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => {
      srv.close((err) => (err ? reject(err) : resolve()));
    });
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.headers['x-api-key'] !== this.apiKey && req.url !== '/api/health') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized WAHA API key' }));
      return;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const urlPath = (req.url ?? '/').split('?')[0] ?? '/';
    this.calls.push({ method: req.method ?? 'GET', path: urlPath, body });

    if (req.method === 'GET' && urlPath === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', engine: 'GOWS' }));
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/sessions/start') {
      const name = String(body.name ?? 'default');
      const cur = this.sessions.get(name);
      const next: MockWahaSessionState = {
        status: cur?.status === 'WORKING' ? 'WORKING' : 'SCAN_QR_CODE',
        qrRaw: cur?.qrRaw ?? `qr_${name}_${Date.now()}`,
        phoneE164: cur?.phoneE164,
        force463OnSend: cur?.force463OnSend,
      };
      this.sessions.set(name, next);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ name, status: next.status }));
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/sessions/stop') {
      const name = String(body.name ?? 'default');
      this.setSessionState(name, { status: 'STOPPED' });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ name, status: 'STOPPED' }));
      return;
    }

    const sessionMatch = urlPath.match(/^\/api\/sessions\/([^/]+)$/);
    if (req.method === 'GET' && sessionMatch) {
      const name = decodeURIComponent(sessionMatch[1] ?? '');
      const st = this.sessions.get(name) ?? { status: 'STOPPED', qrRaw: '' };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          name,
          status: st.status,
          ...(st.phoneE164 ? { me: { id: `${st.phoneE164.replace(/^\+/, '')}@c.us` } } : {}),
          ...(st.errorText ? { error: st.errorText } : {}),
        })
      );
      return;
    }

    const qrMatch = urlPath.match(/^\/api\/([^/]+)\/auth\/qr$/);
    if (req.method === 'GET' && qrMatch) {
      const name = decodeURIComponent(qrMatch[1] ?? '');
      const st = this.sessions.get(name);
      if (!st || !st.qrRaw) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'QR unavailable' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ value: st.qrRaw }));
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/startTyping') {
      this.typingEvents.push({
        session: String(body.session ?? ''),
        chatId: String(body.chatId ?? ''),
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'POST' && ['/api/sendText', '/api/sendFile', '/api/sendPoll'].includes(urlPath)) {
      const sessName = String(body.session ?? '');
      const st = this.sessions.get(sessName);
      if (st?.force463OnSend) {
        res.writeHead(463, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'WAHA 463 timelock blocked', message: '463 timelock' }));
        return;
      }
      this.msgSeq += 1;
      const id = `waha_msg_${this.msgSeq}`;
      this.sentMessages.push({ path: urlPath, body, id });
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id, timestamp: Math.floor(Date.now() / 1000) }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Unknown mock route ${req.method} ${urlPath}` }));
  }
}

export function signWahaBody(secret: string, bodyObj: unknown): { rawBody: string; signature: string } {
  const rawBody = JSON.stringify(bodyObj);
  const signature = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return { rawBody, signature };
}
