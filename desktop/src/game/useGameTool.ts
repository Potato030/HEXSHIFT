import { useState } from 'react';
import type { GameId } from '../../shared/types';
import { definition } from '../catalog';
import type { Report } from '../controlModel';

export function useGameTool(game: GameId, plain: boolean, report: Report) {
  const [leadersOpen, setLeadersOpen] = useState(false);
  const [leadersInstalled, setLeadersInstalled] = useState(false);
  const tool = plain ? undefined : definition(game).tool;
  const gameTool =
    tool === 'leaders'
      ? {
          label: '선택 모드 설치',
          onClick: () => setLeadersOpen(true),
        }
      : tool === 'mods'
        ? {
            label: '내부 모드 폴더',
            onClick: () => void window.hexshift.runGameTool(game, 'mods').catch(report),
            importSave: definition(game).saveExtension
              ? () => void window.hexshift.runGameTool(game, 'import-save').catch(report)
              : undefined,
          }
        : undefined;
  return {
    gameTool,
    leadersOpen: tool === 'leaders' && leadersOpen,
    setLeadersOpen,
    leadersInstalled,
    setLeadersInstalled,
  };
}
