import { useCallback, useEffect, useRef, useState } from 'react';

/** Calls `onSound(size)` with 1..3 when the room suddenly gets louder. */
export default function useMicrophone(onSound, onError) {
  const [listening, setListening] = useState(false);
  const stop = useRef(null);
  const handler = useRef(onSound);
  handler.current = onSound;

  const listen = useCallback(async (on) => {
    if (stop.current) { stop.current(); stop.current = null; }
    if (!on) { setListening(false); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let usual = 0.02;
      let rest = 0;
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const level = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
        rest -= 1;
        const jump = level / Math.max(usual, 0.008);
        if (rest <= 0 && jump > 2.5) {
          handler.current(jump > 9 ? 3 : jump > 5 ? 2 : 1);
          rest = 15;
        }
        usual += (level - usual) * 0.03;
      }, 40);
      stop.current = () => {
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        audio.close();
      };
      setListening(true);
    } catch (e) {
      setListening(false);
      onError('The microphone is not available. Allow it in your browser and try again.');
    }
  }, [onError]);

  useEffect(() => () => stop.current && stop.current(), []);
  return [listening, listen];
}
