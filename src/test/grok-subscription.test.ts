import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchGrokSubscription, parseGrokSubscription } from '../shared/grok-subscription.ts';

function varint(value: number): number[] {
  const bytes: number[] = [];
  let remaining = value;
  do {
    let byte = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining) byte |= 0x80;
    bytes.push(byte);
  } while (remaining);
  return bytes;
}

function lengthField(field: number, payload: number[]): number[] {
  return [...varint((field << 3) | 2), ...varint(payload.length), ...payload];
}

test('Grok gRPC-web 响应提取已用百分比与周重置窗口', () => {
  const float = new Uint8Array(4);
  new DataView(float.buffer).setFloat32(0, 25, true);
  const reset = 1_800_604_800;
  const inner = [
    ...varint((1 << 3) | 5),
    ...float,
    ...lengthField(5, [...varint(1 << 3), ...varint(reset)]),
  ];
  const protobuf = lengthField(1, inner);
  const frame = new Uint8Array([0, 0, 0, 0, protobuf.length, ...protobuf]);
  const usage = parseGrokSubscription(frame, 1_800_000_000);
  assert.equal(usage?.quota?.windows[0].label, '7d');
  assert.equal(usage?.quota?.windows[0].remainingPercent, 75);
  assert.equal(usage?.quota?.windows[0].resetMs, reset * 1000);
});

test('Grok 查询发送空 gRPC-web 帧与 OAuth Token', async () => {
  let headers: Record<string, string> = {};
  let body: BodyInit | null | undefined;
  const request = (async (_input: string | URL | Request, init?: RequestInit) => {
    headers = init?.headers as Record<string, string>;
    body = init?.body;
    return new Response(new Uint8Array(), { status: 200, headers: { 'grpc-status': '0' } });
  }) as typeof fetch;
  await fetchGrokSubscription('token', request);
  assert.equal(headers.Authorization, 'Bearer token');
  assert.equal(headers['Content-Type'], 'application/grpc-web+proto');
  assert.equal((body as Uint8Array).byteLength, 5);
});

