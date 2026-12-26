import { useEffect, useState } from 'react';
import type { UpdateState } from '../../shared/types';
import type { Report } from '../controlModel';
export function useUpdates(report: Report) {
  const [update, setUpdate] = useState<UpdateState | null>(null);

  useEffect(() => {
    const bridge = window.hexshift;
    if (!bridge) return;
    let active = true,
      hasEvent = false;
    const unsubscribe = bridge.subscribe((event) => {
      if (event.event === 'update') {
        hasEvent = true;
        setUpdate(event.data);
      }
    });
    bridge
      .updateStatus()
      .then((value) => {
        if (active && !hasEvent) setUpdate(value);
      })
      .catch(report);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [report]);
  return {
    update,
    check: () => void window.hexshift.checkUpdates().then(setUpdate).catch(report),
    respond: (id: string, accept: boolean) => void window.hexshift.respondToUpdate(id, accept).catch(report),
  };
}
