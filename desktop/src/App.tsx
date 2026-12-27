import type { CSSProperties } from 'react';
import { useWorkspace } from './app/useWorkspace';
import { Sidebar } from './app/Sidebar';
import { TitleBar } from './app/TitleBar';
import { Dialogs } from './app/Dialogs';
import { GameScreen } from './game/GameScreen';
import { Library, PlainGame } from './library/Library';
import { Toast } from './notifications/Toast';
import { Tooltip } from './ui/Tooltip';

export default function App() {
  const workspace = useWorkspace();
  const {
    options,
    game,
    view,
    plain,
    currentGame,
    libraryItems,
    search,
    setSearch,
    change,
    openGame,
    report,
    working,
    progress,
    opening,
    plainBusy,
    plainStatus,
    star,
    launchPlain,
    setSection,
    notice,
    setNotice,
  } = workspace;
  return (
    <div
      className={[
        'app-shell',
        'tone-' + (options?.theme || 'mint'),
        options?.contrast && 'high-contrast',
        options?.largeText && 'large-text',
        options?.reduceMotion && 'reduce-motion',
        options?.hiddenKeys.includes(game) && 'hide-keys',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <TitleBar {...workspace} />
      <Sidebar {...workspace} />
      <main
        className={'main-content ' + (view === 'library' ? 'library-view' : plain ? 'plain-view' : '')}
        style={
          {
            '--hero':
              !options?.hiddenArt.includes(currentGame.id) && (currentGame.hero || currentGame.header)
                ? 'url("' + (currentGame.hero || currentGame.header) + '")'
                : 'none',
          } as CSSProperties
        }
      >
        {view === 'library' ? (
          options && (
            <Library
              items={libraryItems}
              options={options}
              query={search}
              setQuery={setSearch}
              change={change}
              open={(item) => void openGame(item).catch(report)}
              working={(working && !progress) || opening || plainBusy}
              star={star}
            />
          )
        ) : plain ? (
          <PlainGame
            key={plain.id}
            item={plain}
            star={() => star(plain.id)}
            launch={() => void launchPlain(plain)}
            settings={() => setSection('game')}
            busy={plainBusy}
            status={plainStatus}
            hidden={!!options?.hiddenArt.includes(plain.id)}
          />
        ) : (
          <GameScreen {...workspace} />
        )}
      </main>
      {notice && <Toast notice={notice} dismiss={() => setNotice(null)} />}
      <Dialogs {...workspace} />
      <Tooltip />
    </div>
  );
}
