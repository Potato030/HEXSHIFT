import { games, isTrainer } from './catalog';
import type { GameId } from '../shared/types';
import type { DesktopOptions, LibraryInfo, BuildProfile } from '../shared/types';

export type LibraryGame = {
  id: string;
  game?: GameId;
  title: string;
  initials: string;
  genres: string;
  source: string;
  installed: boolean;
  favorite: boolean;
  recent: number;
  minutes: number | null;
  supported: boolean;
  incompatible?: boolean;
  profile?: BuildProfile;
  icon?: string;
  header?: string;
  cover?: string;
  hero?: string;
};

export function buildLibrary(
  data: LibraryInfo,
  options: DesktopOptions | null,
  assets: string
): LibraryGame[] {
  const favorite = (id: string) => !!options?.favorites.includes(id);
  const known = games.map((item) => {
    const facts = data.games[item.id];
    const local =
      !!options?.customFiles[item.id] && (options.localGames.includes(item.id) || !facts?.installed);
    const url = (kind: string) => (assets ? assets + 'games/' + item.id + '-' + kind + '.jpg' : undefined);
    return {
      id: item.id,
      game: item.id,
      title: item.title,
      initials: item.initials,
      genres: item.genres?.join(', ') || '',
      source: local ? '직접 등록' : 'Steam',
      installed: local || !!facts?.installed,
      favorite: favorite(item.id),
      recent: facts?.lastPlayed || 0,
      minutes: facts?.minutes ?? null,
      supported: isTrainer(item.id),
      incompatible: (local ? facts?.localCompatible : facts?.compatible) === false,
      profile: local ? facts?.localProfile : facts?.profile,
      icon: url('icon'),
      header: facts?.art?.header || url('hero'),
      hero: facts?.art?.hero || url('hero'),
      cover: facts?.art?.cover || url('cover'),
    };
  });
  const other = data.extra.map((item) => {
    const words = item.title.match(/[\p{L}\p{N}]+/gu) || [];
    const initials =
      words.length > 1
        ? words
            .slice(0, 3)
            .map((word) => Array.from(word)[0])
            .join('')
        : Array.from(words[0] || 'HS')
            .slice(0, 3)
            .join('');
    return {
      id: item.id,
      title: item.title,
      initials: item.initials || initials.toUpperCase(),
      genres: item.genres || '',
      source: item.source || 'Steam',
      installed: item.installed,
      favorite: favorite(item.id),
      recent: item.lastPlayed || 0,
      minutes: item.minutes,
      supported: false,
      hero: item.hero,
      header: item.header,
      cover: item.cover,
      icon: item.header || item.cover,
    };
  });
  return [...known, ...other];
}
export function filterLibrary(
  items: LibraryGame[],
  sort: DesktopOptions['librarySort'],
  favorites: boolean,
  query: string
) {
  const key = query.trim().toLocaleLowerCase();
  return items
    .filter(
      (item) =>
        (!favorites || item.favorite) &&
        [item.title, item.initials, item.genres, item.source].some((value) =>
          value.toLocaleLowerCase().includes(key)
        )
    )
    .sort(
      (a, b) =>
        (sort === 'recent' ? b.recent - a.recent : 0) ||
        a.title.localeCompare(b.title, 'ko', { numeric: true, sensitivity: 'base' })
    );
}
export function sidebarGroups(items: LibraryGame[], options: DesktopOptions | null) {
  const visible = filterLibrary(
    items.filter((item) => !options?.hiddenGames.includes(item.id)),
    options?.librarySort || 'recent',
    false,
    ''
  );
  return {
    favorites: visible.filter((item) => item.favorite),
    others: visible.filter((item) => !item.favorite),
  };
}
