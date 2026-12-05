import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Express } from 'express';

export interface RawClient {
  close: () => Promise<void>;
  send: (method: string, path: string, options?: { body?: unknown; headers?: Record<string, string> }) => Promise<RawResponse>;
}

export interface RawResponse {
  body: string;
  headers: http.IncomingHttpHeaders;
  status: number;
}

/**
 * Sends requests with the path exactly as written. supertest (through the WHATWG URL parser)
 * would resolve `..` segments and backslashes before the request leaves, so a test of how the
 * server treats such a path needs Node's own client, which sends the request target unchanged.
 */
export async function rawClient(app: Express): Promise<RawClient> {
  const server: Server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => { resolve(listening); });
  });
  const { port } = server.address() as AddressInfo;

  const send: RawClient['send'] = (method, path, options = {}) => new Promise((resolve, reject) => {
    const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
    const req = http.request({
      agent: false,
      headers: {
        ...(payload === undefined ? {} : { 'content-length': Buffer.byteLength(payload), 'content-type': 'application/json' }),
        ...options.headers,
      },
      host: '127.0.0.1',
      method,
      path,
      port,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        resolve({ body: Buffer.concat(chunks).toString('utf8'), headers: res.headers, status: res.statusCode ?? 0 });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });

  return {
    close: () => new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    }),
    send,
  };
}
