import { useEffect, useState } from 'react';
import type { DesktopOptions } from '../../shared/types';
import type { Report, Change } from '../controlModel';
import type { View } from '../model';
const bridge = window.hexshift;

export function usePreferences(report: Report, setView: (view: View) => void) {
  const [options, setOptions] = useState<DesktopOptions | null>(null);
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    bridge
      .getOptions()
      .then((value) => {
        if (!active) return;
        setOptions(value);
        if (value.startInLibrary) setView('library');
      })
      .catch(report);

    return () => {
      active = false;
    };
  }, [report, setView]);
  const change: Change = (patch) => {
    void bridge.setOptions(patch).then(setOptions).catch(report);
  };
  const reload = async () => setOptions(await bridge.getOptions());
  return { options, change, reload };
}
