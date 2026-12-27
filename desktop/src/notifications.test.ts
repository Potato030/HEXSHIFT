import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveNotice } from './notifications/useNotifications';
import { pushEvent } from './notifications/history';

const body = '직접 소유하고 통제하는 자국 지점을 선택하세요.';
const prefix = "Error invoking remote method 'engine:request': Error: ";
const request = { heading: '요청을 완료하지 못했어요', message: prefix + body, error: true };

test('only the leading engine request error wrapper is removed', () => {
  assert.deepEqual(resolveNotice(request), { ...request, message: body });
  for (const message of [body, 'Error: ' + body, '안내 ' + request.message,
    request.message.replace('engine:request', 'preferences:get')]) {
    const other = { ...request, message };
    assert.equal(resolveNotice(other), other);
  }
  const success = { ...request, error: false };
  assert.equal(resolveNotice(success), success);
});

test('a matching engine error keeps its title and produces a single recent history entry', () => {
  const first = { heading: '최대 지배도 보정', message: body, error: true, time: 100 };
  const resolved = resolveNotice(request, first);
  assert.equal(resolved, first);
  assert.deepEqual(pushEvent([first], { ...resolved, time: 120 }), [first]);
  assert.equal(resolveNotice(request, { ...first, error: false }).heading, request.heading);
  assert.equal(resolveNotice(request, { ...first, message: '다른 오류' }).message, body);
});
