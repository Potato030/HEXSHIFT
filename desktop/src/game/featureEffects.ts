import type { Feature } from '../../shared/types';
import { definition } from '../catalog';

const numbers = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 });
const format = (n: number) => numbers.format(n).replace('-', '−');
const inputUnit = ({ unitLabel }: Feature) =>
  unitLabel && !['증감', '최종값'].includes(unitLabel) ? unitLabel : '';

export function inputLimits(feature: Feature) {
  // Limits always describe the input, even when the effect uses a different scale.
  const suffix = inputUnit(feature) === '천 명' ? '' : inputUnit(feature);
  return {
    range: format(feature.min) + suffix + ' ~ ' + format(feature.max) + suffix,
    step: format(feature.step) + suffix,
  };
}

export type EffectLine = { before: string; amount?: string; after?: string };

export function describeEffect(f: Feature, value: number): EffectLine {
  const hint = f.hint || f.label;
  const effect = definition(f.game).effects?.[f.id];
  if (!effect || f.mode === 'pending') return { before: hint };
  if (value === 0) {
    if (effect.zero) return { before: effect.zero };
    if (f.kind === 'modifier') return { before: '보정 해제' };
    if (effect.negative || effect.text.includes('{change}')) return { before: '수치 변화 없음' };
  }
  const text = value < 0 && effect.negative ? effect.negative : effect.text;
  const [before, after] = text.split('{value}');
  if (after === undefined) return { before };
  const target = f.targets?.[f.targetIndex ?? 0] || f.targets?.[0] || '';
  const parts = { target, hint, change: value < 0 ? '감소' : '증가' };
  const fill = (str: string) => str.replace(/\{(hint|target|change)\}/g, (_, key: keyof typeof parts) => parts[key]);
  const amount = format(Math.abs(value) * (effect.scale ?? 1)) + (effect.unit ?? inputUnit(f));
  return { before: fill(before), amount, after: fill(after) };
}
