import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notice } from '../../shared/types';

export function useRecording(notify: (value: Notice) => void, report: (error: unknown) => void) {
  const video = window.hexshift?.video;
  const [phase, setPhase] = useState<'idle' | 'choosing' | 'recording' | 'saving'>('idle');
  const [started, setStarted] = useState(0);
  const current = useRef<MediaRecorder | null>(null);
  const stop = useCallback(() => {
    const item = current.current;
    if (item && item.state !== 'inactive') {
      setPhase('saving');
      item.stop();
    }
  }, []);
  useEffect(() => {
    if (!video) return;
    const off = window.hexshift?.subscribe((event) => {
      if (event.event === 'stopRecording') stop();
    });
    return () => {
      off?.();
      stop();
    };
  }, [stop, video]);
  async function start() {
    if (!video || phase !== 'idle' || current.current) return;
    setPhase('choosing');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 30 } },
        audio: false,
      });
      const recorder = new MediaRecorder(stream, {
        mimeType: 'video/webm;codecs=vp8',
        videoBitsPerSecond: 5_000_000,
      });
      current.current = recorder;
      let writes = Promise.resolve(),
        failed = false;
      const fail = (error: unknown) => {
        if (!failed) {
          failed = true;
          report(error);
          stop();
        }
      };
      recorder.ondataavailable = (event) => {
        if (!event.data.size || failed) return;
        writes = writes
          .then(async () => {
            if (failed) return;
            const data = event.data;
            for (let i = 0; i < data.size; i += 1024 * 1024) {
              const part = data.slice(i, i + 1024 * 1024);
              await video.write(new Uint8Array(await part.arrayBuffer()));
            }
          })
          .catch(fail);
      };
      recorder.onerror = () => fail(new Error('게임 창을 녹화할 수 없습니다.'));
      recorder.onstop = async () => {
        setPhase('saving');
        stream?.getTracks().forEach((t) => t.stop());
        try {
          await writes;
          const file = await video.finish();
          if (!failed && file) notify({ heading: '게임 녹화를 저장했습니다', message: file, error: false });
          else if (!failed) report(new Error('녹화된 영상이 없습니다.'));
        } catch (e) {
          report(e);
        } finally {
          current.current = null;
          setPhase('idle');
        }
      };
      stream.getVideoTracks()[0].onended = stop;
      recorder.start(1000);
      setStarted(Date.now());
      setPhase('recording');
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop());
      current.current = null;
      await video.finish().catch(report);
      setPhase('idle');
      if (!(error instanceof DOMException && error.name === 'NotAllowedError')) report(error);
    }
  }
  return video ? { phase, started, start, stop } : null;
}
export type Recording = NonNullable<ReturnType<typeof useRecording>>;
