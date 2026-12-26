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
  useEffect(() => {
    if (!options?.settingsReadOnly) return;
    let active = true;
    const timer = setTimeout(() => {
      void bridge.getOptions().then(value => {
        if (active) setOptions(value);
      }).catch(report);
    }, 3000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [options, report]);
  const reload = async () => setOptions(await bridge.getOptions());
  const change: Change = (patch) => {
    // Never send a change based on placeholders while the file was locked.
    if (!options || options.settingsReadOnly) {
      void reload().catch(report);
      return;
    }
    void bridge.setOptions(patch).then(setOptions).catch(report);
  };
  return { options, change, reload };
}
