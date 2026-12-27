import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterSessionsByRoom,
  formatElapsed,
  formatRelativeTime,
  generateSessionId,
  isInitialAdminRoute,
  isSessionStale,
  sanitizeParticipantName,
  sanitizeRoomCode,
  summarizeUserAgent,
} from './sessionUtils';
import type { CameraSessionDoc } from '../types';

test('sanitizes participant names and room codes safely', () => {
  assert.equal(sanitizeParticipantName('   '), 'Guest participant');
  assert.equal(sanitizeParticipantName('  Hasan   Ali  '), 'Hasan Ali');
  assert.equal(sanitizeRoomCode(''), 'MAIN');
  assert.equal(sanitizeRoomCode('desk 1!@#'), 'DESK1');
});

test('formats elapsed timer and relative times cleanly', () => {
  assert.equal(formatElapsed(0), '00:00');
  assert.equal(formatElapsed(125), '02:05');
  assert.equal(formatRelativeTime(1000, 5000), 'Just now');
  assert.equal(formatRelativeTime(0, 45_000), '45s ago');
  assert.equal(formatRelativeTime(0, 180_000), '3m ago');
});

test('summarizes user agents and generates unique session IDs', () => {
  assert.equal(
    summarizeUserAgent('Mozilla/5.0 (Linux; Android 14) Chrome/126.0'),
    'Android · Chrome',
  );
  const idA = generateSessionId(1700000000000);
  const idB = generateSessionId(1700000000000);
  assert.ok(idA.startsWith('cam-1700000000000-'));
  assert.notEqual(idA, idB);
});

test('filters sessions by room and status and parses admin route query', () => {
  const sample: CameraSessionDoc[] = [
    {
      id: '1',
      participantName: 'A',
      roomCode: 'MAIN',
      status: 'waiting',
      createdAtMs: 200,
      endedAtMs: null,
      userAgentShort: 'Android · Chrome',
    },
    {
      id: '2',
      participantName: 'B',
      roomCode: 'LAB',
      status: 'ended',
      createdAtMs: 300,
      endedAtMs: 400,
      userAgentShort: 'Windows · Edge',
    },
  ];
  assert.equal(filterSessionsByRoom(sample, 'ALL', false).length, 1);
  assert.equal(filterSessionsByRoom(sample, 'LAB', true).length, 1);
  assert.equal(filterSessionsByRoom(sample, 'MAIN', true)[0].id, '1');
  assert.equal(isInitialAdminRoute('?admin=1'), true);
  assert.equal(isInitialAdminRoute('', '/admin'), true);
  assert.equal(isInitialAdminRoute('', '/admin/'), true);
  assert.equal(isInitialAdminRoute('', '/admin/index.html'), true);
  assert.equal(isInitialAdminRoute('', '/', '#admin'), true);
  assert.equal(isInitialAdminRoute('', '/', '#/admin'), true);
  assert.equal(isInitialAdminRoute('', '/'), false);
  assert.equal(isInitialAdminRoute(''), false);
  assert.equal(
    isSessionStale({ status: 'waiting', createdAtMs: 0, lastHeartbeatMs: 1000 }, 100_000, 90_000),
    true,
  );
  assert.equal(
    isSessionStale({ status: 'connected', createdAtMs: 0, lastHeartbeatMs: 50_000 }, 100_000, 90_000),
    false,
  );
  assert.equal(
    isSessionStale({ status: 'ended', createdAtMs: 0, lastHeartbeatMs: 0 }, 200_000, 90_000),
    false,
  );
});
