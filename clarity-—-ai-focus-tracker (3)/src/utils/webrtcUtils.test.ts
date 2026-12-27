import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IceCandidateBuffer,
  computeKbps,
  formatStreamStats,
  generateViewerId,
  isPeerStateConnected,
  isPeerStateFailed,
  isValidIceCandidateDoc,
} from './webrtcUtils';

test('buffers ICE candidates before remote description and flushes in order without duplicates', () => {
  const buf = new IceCandidateBuffer();
  const c1 = { candidate: 'candidate:1 1 UDP 100 1.2.3.4 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 };
  const c2 = { candidate: 'candidate:2 1 UDP 90 1.2.3.4 5001 typ srflx', sdpMid: '0', sdpMLineIndex: 0 };
  const c3 = { candidate: 'candidate:3 1 UDP 80 1.2.3.4 5002 typ relay', sdpMid: '0', sdpMLineIndex: 0 };

  assert.equal(buf.push('id-1', c1), null);
  assert.equal(buf.push('id-1', c1), null); // duplicate ignored
  assert.equal(buf.push('id-2', c2), null);
  assert.equal(buf.pendingCount, 2);

  const flushed = buf.markRemoteReady();
  assert.deepEqual(flushed, [c1, c2]);
  assert.equal(buf.pendingCount, 0);

  // Subsequent candidate passes straight through, duplicate still ignored
  assert.equal(buf.push('id-2', c2), null);
  assert.deepEqual(buf.push('id-3', c3), c3);

  buf.reset();
  assert.equal(buf.isRemoteReady(), false);
  assert.equal(buf.push('id-1', c1), null); // accepted again after reset
  assert.equal(buf.pendingCount, 1);
});

test('formats WebRTC live stream stats cleanly', () => {
  assert.equal(formatStreamStats(null), '');
  assert.equal(
    formatStreamStats({ width: 960, height: 540, fps: 29.7, kbps: 480 }),
    '960×540 · 30 fps · 480 kbps',
  );
  assert.equal(
    formatStreamStats({ width: 1280, height: 720, fps: 30, kbps: 1500 }),
    '1280×720 · 30 fps · 1.5 Mbps',
  );
  assert.equal(computeKbps(1000, 2000, 1000), 8);
  assert.equal(computeKbps(2000, 1000, 1000), 0);
});

test('validates ICE docs, peer state checks, and unique viewer IDs', () => {
  assert.equal(isValidIceCandidateDoc({ candidate: 'candidate:1' }), true);
  assert.equal(isValidIceCandidateDoc({ candidate: '' }), false);
  assert.equal(isValidIceCandidateDoc({}), false);

  assert.equal(isPeerStateConnected('connected', 'checking'), true);
  assert.equal(isPeerStateConnected('connecting', 'completed'), true);
  assert.equal(isPeerStateConnected('connecting', 'checking'), false);

  assert.equal(isPeerStateFailed('failed', 'checking'), true);
  assert.equal(isPeerStateFailed('connecting', 'failed'), true);
  assert.equal(isPeerStateFailed('connecting', 'disconnected'), false);

  const a = generateViewerId(1700000000000);
  const b = generateViewerId(1700000000000);
  assert.ok(a.startsWith('view-1700000000000-'));
  assert.notEqual(a, b);
});
