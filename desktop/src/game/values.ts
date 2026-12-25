import type { Feature } from '../../shared/types';
export function precision(step: number): number {
  return Math.min(6, (String(step).split('.')[1] || '').length);
}
export function formatValue(value: number, step: number): string {
  return value.toFixed(precision(step));
}
export function boundedValue(text: string, feature: Pick<Feature, 'min' | 'max' | 'step'>): number | null {
  if (!text.trim()) return null;
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return Number(Math.min(feature.max, Math.max(feature.min, value)).toFixed(precision(feature.step)));
}
export function steppedValue(
  value: number,
  direction: number,
  feature: Pick<Feature, 'min' | 'max' | 'step'>
): number {
  return boundedValue(String(value + direction * feature.step), feature)!;
}
