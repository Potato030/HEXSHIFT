import { useEffect, useState } from 'react';
import type { Recording } from './useRecording';
import { clockText } from '../controlModel';
export function RecordStatus({ video }: { video: Recording }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <button
      className="rec-stop"
      disabled={video.phase !== 'recording'}
      onClick={video.stop}
      aria-label="녹화 중지 및 저장"
    >
      <i />
      {video.phase === 'recording' ? clockText(now - video.started) + ' 중지' : '저장 중…'}
    </button>
  );
}
