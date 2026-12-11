let activeAudio: HTMLAudioElement | null = null;
const ttsCache = new Map<string, string>();

export function stopBritishSpeech(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function speakWithBrowserBritishFallback(text: string, rate = 0.96): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const britishVoice =
      voices.find((v) => v.lang === 'en-GB' && /daniel|arthur|oliver|george|google uk english male/i.test(v.name)) ||
      voices.find((v) => v.lang === 'en-GB') ||
      voices.find((v) => v.lang.startsWith('en'));
    if (britishVoice) utterance.voice = britishVoice;
    utterance.lang = 'en-GB';
    utterance.rate = rate;
    utterance.pitch = 0.98;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

export async function playBritishSpeech(
  text: string,
  options?: { style?: string; rate?: number; onStart?: () => void; onEnd?: () => void }
): Promise<void> {
  const clean = text.replace(/[*_`#]/g, '').trim();
  if (!clean) return;

  stopBritishSpeech();
  options?.onStart?.();

  const cacheKey = `${options?.style || 'default'}::${clean.slice(0, 600)}`;
  try {
    let audioSrc = ttsCache.get(cacheKey);
    if (!audioSrc) {
      const res = await fetch('/api/tutor/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean.slice(0, 1200),
          style: options?.style,
        }),
      });
      if (!res.ok) {
        throw new Error('TTS endpoint unavailable');
      }
      const data = (await res.json()) as { audioBase64?: string };
      if (!data.audioBase64) {
        throw new Error('No audio returned');
      }
      audioSrc = `data:audio/wav;base64,${data.audioBase64}`;
      if (ttsCache.size > 24) {
        const firstKey = ttsCache.keys().next().value;
        if (firstKey) ttsCache.delete(firstKey);
      }
      ttsCache.set(cacheKey, audioSrc);
    }

    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(audioSrc);
      audio.playbackRate = options?.rate ?? 1;
      activeAudio = audio;
      audio.onended = () => {
        if (activeAudio === audio) activeAudio = null;
        resolve();
      };
      audio.onerror = () => {
        if (activeAudio === audio) activeAudio = null;
        reject(new Error('Audio playback failed'));
      };
      audio.play().catch(reject);
    });
  } catch {
    await speakWithBrowserBritishFallback(clean, options?.rate ?? 0.96);
  } finally {
    options?.onEnd?.();
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio recording.'));
    reader.readAsDataURL(blob);
  });
}
