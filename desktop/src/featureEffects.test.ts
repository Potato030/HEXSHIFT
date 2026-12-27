import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Feature } from '../shared/types';
import { describeEffect, inputLimits } from './game/featureEffects';

function row(game: Feature['game'], id: string, fields: Partial<Feature> = {}): Feature {
  return {
    game, id, label: id, group: '', mode: 'external', kind: 'number', status: 'direct',
    step: 1, min: -100, max: 100, value: 0, unitScale: 1, hint: '', enabled: false,
    ready: false, pinned: false, ...fields,
  };
}

function line(f: Feature, value: number) {
  const { before, amount, after } = describeEffect(f, value);
  return [before, amount, after].join('');
}

test('the effect follows the signed input, independent of the live balance', () => {
  const cash = row('eu5', 'A1', { current: 54321, min: -1000000, max: 1000000, step: 10000 });
  assert.equal(line(cash, 10000), '국고에 10,000두카트 추가');
  assert.equal(line(cash, -1000000), '국고에서 1,000,000두카트 차감');
  assert.equal(line(cash, 0), '수치 변화 없음');
  assert.deepEqual(inputLimits(cash), { range: '−1,000,000 ~ 1,000,000', step: '10,000' });
  assert.equal(line(row('eu5', 'culture_tradition'), -10), '문화 전통 10 감소');
  assert.equal(line(row('eu5', 'A5', { kind: 'action' }), 0), '전쟁 피로도를 0으로 초기화');
});

test('input units, absolute values, reductions and persistent modifiers keep their meaning', () => {
  const manpower = row('eu4', 'EU4_manpower', { unitLabel: '천 명', step: 10 });
  assert.equal(line(manpower, 50), '인력 50,000명 증가');
  assert.equal(inputLimits(manpower).step, '10');
  assert.equal(line(row('eu4', 'EU4_corrupt', { unitLabel: '최종값' }), 0), '부패도 0 설정');
  assert.equal(line(row('eu5', 'rebel_relief', { unitLabel: '%p' }), 2.5), '가장 앞선 반란의 진행도 2.5%p 감소');
  assert.equal(line(row('eu5', 'A19', { kind: 'modifier' }), -10), '군율 10% 감소');
  const speed = row('eu5', 'research_rate', { kind: 'modifier', unitLabel: '%' });
  assert.equal(line(speed, 25), '켜 둔 동안 연구 속도 25% 증가');
  assert.equal(line(speed, 0), '보정 해제');
  assert.equal(line(row('slotbound', 'speed', { kind: 'modifier', unitLabel: '배' }), 2), '전투 속도 2배로 설정');
  assert.equal(line(row('slotbound', 'coins'), 0), '캠페인 골드 보유량 0 설정');
  assert.equal(line(row('victoria3', 'V3_investment'), 1000000), '투자 풀 £1,000,000 설정');
  assert.match(line(row('victoria3', 'V3_gold'), 0), /£0 설정.*부채.*4배/);
});

test('selected targets, runtime hints and preview-only features stay scoped to the row', () => {
  const cap = row('eu5', 'control_cap', { unitLabel: '%p', targets: ['지도에서 선택', '국가 전체'] });
  assert.equal(line(cap, 125), '지도에서 선택 · 지배도 상한 125%p 증가');
  assert.equal(line({ ...cap, targetIndex: 1 }, 20), '국가 전체 · 지배도 상한 20%p 증가');
  assert.equal(line(row('eu5', 'B8', { hint: '수도 공유 시장에 재화 추가 (철 · 시장 #2)' }), 100),
    '수도 공유 시장에 재화 추가 (철 · 시장 #2) · 100개');
  assert.equal(line(row('elden', 'level', { mode: 'pending', hint: '레벨 설정' }), 0), '레벨 설정');
  assert.equal(line(row('eu5', 'unknown', { hint: '새 기능' }), 1), '새 기능');
});
