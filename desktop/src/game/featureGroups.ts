import type { Feature, GameId } from '../../shared/types';

export type FeatureGroup = {
  key: string;
  label: string;
  entries: Feature[];
};

export function featureGroups(features: Feature[], game: GameId, search: string): FeatureGroup[] {
  const query = search.trim().toLocaleLowerCase();
  const pinned: FeatureGroup = { key: 'pinned', label: '고정됨', entries: [] };
  const categories = new Map<string, FeatureGroup>();

  for (const feature of features) {
    if (feature.game !== game) continue;
    // Reserve category order even when its first row is pinned or filtered out.
    let category = categories.get(feature.group);
    if (!category) {
      category = { key: 'group:' + feature.group, label: feature.group, entries: [] };
      categories.set(feature.group, category);
    }
    if (query && !`${feature.label} ${feature.group}`.toLocaleLowerCase().includes(query)) continue;
    const destination = feature.pinned ? pinned : category;
    destination.entries.push(feature);
  }
  return [pinned, ...categories.values()].filter((group) => group.entries.length > 0);
}
