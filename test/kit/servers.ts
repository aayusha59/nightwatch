// What the fake servers are built from.
import { createHash } from 'node:crypto';
import type { IncomingMessage, RequestListener, Server } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function body(request: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of request) text += chunk;
  return text;
}

export async function listen(answer: RequestListener): Promise<{ server: Server; port: number }> {
  const server = createServer(answer);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { server, port: (server.address() as AddressInfo).port };
}

export interface Rpc { id: number; method: string; params: unknown[] }

const upgraded = (accept: string) => `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`;

// Smallest WebSocket server that can talk to one well-behaved client per connection. Returns a function that sends to it.
export function acceptSocket(request: IncomingMessage, socket: Duplex, onText: (text: string) => void): (message: unknown) => void {
  socket.write(upgraded(createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')));
  let buffer = Buffer.alloc(0);
  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 6) {
      let length = buffer.readUInt8(1) & 127, at = 2;
      if (length === 126) { length = buffer.readUInt16BE(2); at = 4; }
      if (buffer.length < at + 4 + length) return;
      const kind = buffer.readUInt8(0) & 15, mask = buffer.subarray(at, at + 4), data = Buffer.from(buffer.subarray(at + 4, at + 4 + length));
      for (const [i, byte] of data.entries()) data[i] = byte ^ (mask[i % 4] ?? 0);
      if (kind === 8) { socket.end(Buffer.from([136, 0])); return; }
      if (kind === 1) onText(data.toString());
      buffer = buffer.subarray(at + 4 + length);
    }
  });
  socket.on('error', () => {});
  return (message) => {
    const data = Buffer.from(JSON.stringify(message)), head = data.length < 126 ? Buffer.from([129, data.length]) : Buffer.from([129, 126, data.length >> 8, data.length & 255]);
    if (!socket.destroyed) socket.write(Buffer.concat([head, data]));
  };
}

// Hands a live connection over to a real server, so the local Worker can use it from this PC.
export function forwardSocket(request: IncomingMessage, socket: Duplex, remote: Duplex, accept: string) {
  socket.write(upgraded(accept));
  remote.pipe(socket).pipe(remote);
  remote.on('error', () => socket.destroy());
  request.on('error', () => remote.destroy());
}
