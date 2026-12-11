import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, PhoneOff, Send, Volume2, X } from 'lucide-react';
import type { LanguagePref } from '../../shared/types.ts';
import { blobToBase64, playBritishSpeech, stopBritishSpeech } from '../lib/audio.ts';

interface CallTranscriptLine {
  id: string;
  speaker: 'Arif' | 'Coach Alistair';
  text: string;
}

interface LiveCallModalProps {
  open: boolean;
  targetBand: number;
  languagePref: LanguagePref;
  activeTopic?: string;
  onClose: (summaryTranscript?: CallTranscriptLine[]) => void;
}

function downsampleTo16k(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / 16000;
  const newLength = Math.floor(input.length / ratio);
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const idx = Math.min(input.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, input[idx]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // Ignore probe error
    }
  }
  return '';
}

export const LiveCallModal: React.FC<LiveCallModalProps> = ({
  open,
  targetBand,
  languagePref,
  activeTopic = '',
  onClose,
}) => {
  const [status, setStatus] = useState<'connecting' | 'live' | 'fallback' | 'error'>('connecting');
  const [muted, setMuted] = useState(false);
  const [autoListen, setAutoListen] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lines, setLines] = useState<CallTranscriptLine[]>([]);
  const [errorText, setErrorText] = useState('');
  const [hintText, setHintText] = useState('');
  const [fallbackRecording, setFallbackRecording] = useState(false);
  const [fallbackBusy, setFallbackBusy] = useState(false);
  const [alistairSpeaking, setAlistairSpeaking] = useState(false);
  const [typedTurn, setTypedTurn] = useState('');

  const mutedRef = useRef(false);
  const autoListenRef = useRef(true);
  const openRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const vadCtxRef = useRef<AudioContext | null>(null);
  const vadIntervalRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const fallbackRecorderRef = useRef<MediaRecorder | null>(null);
  const fallbackChunksRef = useRef<BlobPart[]>([]);
  const heardSpeechRef = useRef(false);
  const discardRecordingRef = useRef(false);
  const linesRef = useRef<CallTranscriptLine[]>([]);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    autoListenRef.current = autoListen;
  }, [autoListen]);

  const stopVadMonitor = useCallback(() => {
    if (vadIntervalRef.current !== null) {
      window.clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    const ctx = vadCtxRef.current;
    vadCtxRef.current = null;
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {});
    }
  }, []);

  const stopActiveTurnRecorder = useCallback(
    (discard = false) => {
      discardRecordingRef.current = discard;
      stopVadMonitor();
      const rec = fallbackRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore already stopped
        }
      }
      setFallbackRecording(false);
    },
    [stopVadMonitor]
  );

  const sendUserTextTurn = useCallback(
    async (userText: string, restartListeningAfter: boolean) => {
      const clean = userText.trim();
      if (!clean || !openRef.current) return;

      setLines((prev) => [...prev, { id: `u_${Date.now()}`, speaker: 'Arif', text: clean }]);
      setFallbackBusy(true);
      setErrorText('');
      setHintText('');

      try {
        const chatRes = await fetch('/api/tutor/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: clean,
            history: linesRef.current.map((l) => ({
              role: l.speaker === 'Arif' ? 'user' : 'coach',
              text: l.text,
            })),
            languagePref,
            targetBand,
            newsContext: activeTopic,
          }),
        });
        const chatData = (await chatRes.json()) as {
          replyEn?: string;
          spokenScript?: string;
          upgradedVersion?: string;
          needsUpgrade?: boolean;
          error?: string;
        };
        if (!chatRes.ok) {
          throw new Error(chatData.error || 'Coach Alistair could not reply right now.');
        }

        if (!openRef.current) return;
        const reply = chatData.replyEn || '';
        const spoken = chatData.spokenScript || reply;
        const displayReply =
          chatData.needsUpgrade && chatData.upgradedVersion
            ? `${reply}\n\nBand 9 Upgrade: "${chatData.upgradedVersion}"`
            : reply;

        setLines((prev) => [
          ...prev,
          { id: `c_${Date.now()}`, speaker: 'Coach Alistair', text: displayReply },
        ]);

        if (spoken) {
          setAlistairSpeaking(true);
          await playBritishSpeech(spoken);
          setAlistairSpeaking(false);
        }
      } catch (err) {
        setAlistairSpeaking(false);
        setErrorText(err instanceof Error ? err.message : 'Voice reply failed.');
      } finally {
        setFallbackBusy(false);
      }

      if (
        restartListeningAfter &&
        openRef.current &&
        autoListenRef.current &&
        !mutedRef.current
      ) {
        window.setTimeout(() => {
          if (openRef.current && autoListenRef.current && !mutedRef.current) {
            void startFallbackListeningRef.current(true);
          }
        }, 250);
      }
    },
    [activeTopic, languagePref, targetBand]
  );

  const startFallbackListening = useCallback(
    async (withAutoVad: boolean) => {
      if (!openRef.current || mutedRef.current || fallbackBusy) return;
      if (fallbackRecorderRef.current && fallbackRecorderRef.current.state !== 'inactive') return;

      let stream = streamRef.current;
      if (!stream || stream.getAudioTracks().every((t) => t.readyState !== 'live')) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          streamRef.current = stream;
        } catch {
          setErrorText('Microphone permission is required to speak.');
          return;
        }
      }

      if (!openRef.current) return;

      const preferredType = pickRecorderMimeType();
      let rec: MediaRecorder;
      try {
        rec = preferredType
          ? new MediaRecorder(stream, { mimeType: preferredType })
          : new MediaRecorder(stream);
      } catch {
        rec = new MediaRecorder(stream);
      }

      const actualMime = (rec.mimeType || preferredType || 'audio/webm').split(';')[0];
      fallbackChunksRef.current = [];
      heardSpeechRef.current = !withAutoVad; // Manual press always submits unless discarded
      discardRecordingRef.current = false;

      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) fallbackChunksRef.current.push(ev.data);
      };

      rec.onstop = async () => {
        stopVadMonitor();
        setFallbackRecording(false);
        if (discardRecordingRef.current || !openRef.current) return;

        const blob = new Blob(fallbackChunksRef.current, { type: actualMime });
        if (blob.size < 450 || (withAutoVad && !heardSpeechRef.current)) {
          setHintText('No clear speech heard—tap "Speak" whenever you are ready.');
          return;
        }

        setFallbackBusy(true);
        setErrorText('');
        setHintText('');
        try {
          const audioBase64 = await blobToBase64(blob);
          const trRes = await fetch('/api/tutor/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64, mimeType: actualMime }),
          });
          const trData = (await trRes.json()) as { transcript?: string; error?: string };
          if (!trRes.ok) {
            throw new Error(trData.error || 'Could not transcribe voice recording.');
          }
          const userText = (trData.transcript || '').trim();
          if (!userText) {
            setHintText('Could not catch your words clearly—please speak a bit closer to the mic and tap Speak.');
            setFallbackBusy(false);
            return;
          }
          await sendUserTextTurn(userText, true);
        } catch (err) {
          setErrorText(err instanceof Error ? err.message : 'Voice turn failed.');
          setFallbackBusy(false);
        }
      };

      fallbackRecorderRef.current = rec;
      rec.start(250);
      setFallbackRecording(true);
      setHintText(
        withAutoVad
          ? 'Listening... speak naturally; pauses send automatically.'
          : 'Recording... tap "Send Now" when finished.'
      );

      if (withAutoVad) {
        try {
          const vadCtx = new AudioContext();
          vadCtxRef.current = vadCtx;
          const source = vadCtx.createMediaStreamSource(stream);
          const analyser = vadCtx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);
          const data = new Uint8Array(analyser.fftSize);

          const startedAt = Date.now();
          let speechFrames = 0;
          let lastSpeechAt = 0;

          vadIntervalRef.current = window.setInterval(() => {
            if (!openRef.current || rec.state !== 'recording') {
              stopVadMonitor();
              return;
            }
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            const now = Date.now();

            if (rms > 0.022) {
              speechFrames += 1;
              lastSpeechAt = now;
              if (speechFrames >= 2) {
                heardSpeechRef.current = true;
              }
            }

            if (heardSpeechRef.current && lastSpeechAt > 0 && now - lastSpeechAt > 1700) {
              stopVadMonitor();
              if (rec.state === 'recording') {
                rec.stop();
              }
              return;
            }

            if (!heardSpeechRef.current && now - startedAt > 14000) {
              // Avoid sending empty room audio to API
              discardRecordingRef.current = true;
              stopVadMonitor();
              if (rec.state === 'recording') {
                rec.stop();
              }
              setHintText('Mic paused (no speech detected). Tap "Speak" when ready.');
            }
          }, 120);
        } catch {
          // If AudioContext analyser fails, user still has manual "Send Now" button
        }
      }
    },
    [fallbackBusy, sendUserTextTurn, stopVadMonitor]
  );

  const startFallbackListeningRef = useRef(startFallbackListening);
  useEffect(() => {
    startFallbackListeningRef.current = startFallbackListening;
  }, [startFallbackListening]);

  useEffect(() => {
    openRef.current = open;
    if (!open) return;

    setStatus('connecting');
    setMuted(false);
    mutedRef.current = false;
    setElapsedSec(0);
    setLines([]);
    setErrorText('');
    setHintText('');
    setFallbackRecording(false);
    setFallbackBusy(false);
    setAlistairSpeaking(false);

    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);

    let cancelled = false;

    function appendTranscript(speaker: 'Arif' | 'Coach Alistair', chunk: string) {
      if (!chunk) return;
      setLines((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.speaker === speaker) {
          const updated = [...prev];
          updated[updated.length - 1] = {
            ...last,
            text: `${last.text}${last.text.endsWith(' ') || chunk.startsWith(' ') ? '' : ' '}${chunk}`.trim(),
          };
          return updated;
        }
        return [
          ...prev,
          { id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, speaker, text: chunk.trim() },
        ];
      });
    }

    function clearPlaybackQueue() {
      activeSourcesRef.current.forEach((src) => {
        try {
          src.stop();
        } catch {
          // Ignore already stopped sources
        }
      });
      activeSourcesRef.current.clear();
      if (outputCtxRef.current && outputCtxRef.current.state !== 'closed') {
        nextStartTimeRef.current = outputCtxRef.current.currentTime;
      }
    }

    function schedulePcmAudio(base64Pcm: string) {
      const outCtx = outputCtxRef.current;
      if (!outCtx || outCtx.state === 'closed') return;
      if (outCtx.state === 'suspended') {
        outCtx.resume().catch(() => {});
      }
      const float32 = base64ToFloat32(base64Pcm);
      if (float32.length === 0) return;
      const buffer = outCtx.createBuffer(1, float32.length, 24000);
      buffer.getChannelData(0).set(float32);

      const src = outCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(outCtx.destination);

      const startAt = Math.max(outCtx.currentTime, nextStartTimeRef.current);
      src.start(startAt);
      nextStartTimeRef.current = startAt + buffer.duration;
      activeSourcesRef.current.add(src);
      src.onended = () => {
        activeSourcesRef.current.delete(src);
      };
    }

    async function enterTurnBasedMode() {
      if (cancelled) return;
      setStatus('fallback');
      const greeting = activeTopic
        ? `Good day, Arif! Coach Alistair here. Let's discuss ${activeTopic} for Band ${targetBand.toFixed(1)}—what is your main viewpoint?`
        : `Good day, Arif! Coach Alistair on the line. Tell me how your Band ${targetBand.toFixed(1)} preparation is going today, or share an opinion on any recent news.`;

      setLines([{ id: `greet_${Date.now()}`, speaker: 'Coach Alistair', text: greeting }]);
      setAlistairSpeaking(true);
      await playBritishSpeech(greeting);
      if (cancelled) return;
      setAlistairSpeaking(false);

      if (autoListenRef.current && !mutedRef.current) {
        void startFallbackListeningRef.current(true);
      }
    }

    async function startCall() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone capture is not supported in this browser.');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        // Probe server capability so Cloudflare Pages skips WebSocket delay immediately
        let supportsLiveWs = false;
        try {
          const controller = new AbortController();
          const abortTimer = window.setTimeout(() => controller.abort(), 2000);
          const healthRes = await fetch('/api/health', { signal: controller.signal });
          window.clearTimeout(abortTimer);
          if (healthRes.ok) {
            const healthData = (await healthRes.json()) as { liveWs?: boolean };
            supportsLiveWs = Boolean(healthData.liveWs);
          }
        } catch {
          supportsLiveWs = false;
        }

        if (cancelled) return;

        if (!supportsLiveWs) {
          await enterTurnBasedMode();
          return;
        }

        const inputCtx = new AudioContext();
        const outputCtx = new AudioContext();
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const qs = new URLSearchParams({
          targetBand: String(targetBand),
          languagePref,
          topic: activeTopic,
        });
        const ws = new WebSocket(`${protocol}//${window.location.host}/api/live-call?${qs.toString()}`);
        wsRef.current = ws;

        const wsTimeout = window.setTimeout(() => {
          if (ws.readyState !== WebSocket.OPEN && !cancelled) {
            ws.close();
            void enterTurnBasedMode();
          }
        }, 4000);

        ws.onopen = () => {
          window.clearTimeout(wsTimeout);
          if (cancelled) return;
          setStatus('live');

          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          const silentGain = inputCtx.createGain();
          silentGain.gain.value = 0;

          processor.onaudioprocess = (ev) => {
            if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
            const channelData = ev.inputBuffer.getChannelData(0);
            const pcm16 = downsampleTo16k(channelData, inputCtx.sampleRate);
            ws.send(JSON.stringify({ audio: int16ToBase64(pcm16) }));
          };

          source.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(inputCtx.destination);
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data as string) as {
              audio?: string;
              inputTranscript?: string;
              outputTranscript?: string;
              interrupted?: boolean;
              error?: string;
            };
            if (msg.error) {
              setErrorText(msg.error);
              ws.close();
              void enterTurnBasedMode();
              return;
            }
            if (msg.interrupted) {
              clearPlaybackQueue();
            }
            if (msg.audio) {
              schedulePcmAudio(msg.audio);
            }
            if (msg.inputTranscript) {
              appendTranscript('Arif', msg.inputTranscript);
            }
            if (msg.outputTranscript) {
              appendTranscript('Coach Alistair', msg.outputTranscript);
            }
          } catch {
            // Ignore non-JSON frames
          }
        };

        ws.onerror = () => {
          window.clearTimeout(wsTimeout);
          if (!cancelled) {
            void enterTurnBasedMode();
          }
        };

        ws.onclose = () => {
          window.clearTimeout(wsTimeout);
        };
      } catch (err) {
        setErrorText(
          err instanceof Error
            ? err.message
            : 'Microphone permission is required to call Coach Alistair.'
        );
        setStatus('error');
      }
    }

    void startCall();

    return () => {
      cancelled = true;
      openRef.current = false;
      window.clearInterval(timer);
      stopActiveTurnRecorder(true);
      clearPlaybackQueue();
      stopBritishSpeech();
      try {
        wsRef.current?.close();
      } catch {}
      wsRef.current = null;
      try {
        processorRef.current?.disconnect();
      } catch {}
      processorRef.current = null;
      try {
        streamRef.current?.getTracks().forEach((t) => t.stop());
      } catch {}
      streamRef.current = null;

      const inCtx = inputCtxRef.current;
      inputCtxRef.current = null;
      if (inCtx && inCtx.state !== 'closed') {
        inCtx.close().catch(() => {});
      }

      const outCtx = outputCtxRef.current;
      outputCtxRef.current = null;
      if (outCtx && outCtx.state !== 'closed') {
        outCtx.close().catch(() => {});
      }
    };
  }, [open, targetBand, languagePref, activeTopic, stopActiveTurnRecorder]);

  async function handleManualSpeakButton() {
    if (fallbackRecording) {
      heardSpeechRef.current = true;
      stopActiveTurnRecorder(false);
      return;
    }
    stopBritishSpeech();
    setAlistairSpeaking(false);
    await startFallbackListening(false);
  }

  async function handleTypedTurnSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!typedTurn.trim() || fallbackBusy) return;
    const text = typedTurn;
    setTypedTurn('');
    stopActiveTurnRecorder(true);
    stopBritishSpeech();
    await sendUserTextTurn(text, status === 'fallback');
  }

  if (!open) return null;

  const mins = Math.floor(elapsedSec / 60).toString().padStart(2, '0');
  const secs = (elapsedSec % 60).toString().padStart(2, '0');

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        {/* Top Call Header */}
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src="/src/assets/images/coach_alistair_portrait_1797003206557.jpg"
              alt="Coach Alistair Finch"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-full object-cover object-top border border-slate-700"
            />
            <div>
              <h2 className="text-base font-display font-semibold text-white">
                Coach Alistair · Voice Call
              </h2>
              <p className="text-xs text-slate-300 font-mono tabular-nums">
                {status === 'connecting'
                  ? 'Connecting Oxford Line...'
                  : status === 'live'
                  ? `Live British Call · ${mins}:${secs}`
                  : status === 'fallback'
                  ? `British Voice Call · ${mins}:${secs}`
                  : 'Microphone Unavailable'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose(lines)}
            className="p-2 text-slate-400 hover:text-white rounded-lg cursor-pointer"
            aria-label="Close call window"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Transcript Feed */}
        <div className="flex-1 p-6 overflow-y-auto space-y-4 bg-slate-50 min-h-[260px]">
          {status === 'connecting' && (
            <div className="flex items-center justify-center gap-2 text-xs text-slate-500 py-10">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Dialing Coach Alistair (British RP · Target Band {targetBand.toFixed(1)})...</span>
            </div>
          )}

          {errorText && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-800">
              {errorText}
            </div>
          )}

          {hintText && !errorText && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-900">
              {hintText}
            </div>
          )}

          {lines.length === 0 && status === 'live' && (
            <p className="text-xs text-slate-500 text-center py-8">
              Connected. Speak naturally in English (or Bangla if stuck)—Coach Alistair is listening.
            </p>
          )}

          {lines.map((line) => (
            <div
              key={line.id}
              className={`flex flex-col ${line.speaker === 'Arif' ? 'items-end' : 'items-start'}`}
            >
              <span className="text-[11px] font-medium text-slate-500 mb-1">{line.speaker}</span>
              <div
                className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                  line.speaker === 'Arif'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-900'
                }`}
              >
                {line.text}
              </div>
            </div>
          ))}
        </div>

        {/* Optional quick text input during Voice Call */}
        {status === 'fallback' && (
          <form
            onSubmit={handleTypedTurnSubmit}
            className="px-6 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center gap-2"
          >
            <input
              type="text"
              value={typedTurn}
              onChange={(e) => setTypedTurn(e.target.value)}
              placeholder="Type a quick line if you prefer not to use mic..."
              disabled={fallbackBusy}
              className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
            />
            <button
              type="submit"
              disabled={fallbackBusy || !typedTurn.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-3 h-3" />
              <span>Send</span>
            </button>
          </form>
        )}

        {/* Bottom Call Controls */}
        <div className="px-6 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          {status === 'fallback' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleManualSpeakButton}
                disabled={fallbackBusy || alistairSpeaking}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  fallbackRecording
                    ? 'bg-red-700 text-white hover:bg-red-800'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                } disabled:opacity-50`}
              >
                {fallbackBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
                <span>
                  {fallbackBusy
                    ? 'Alistair is replying...'
                    : alistairSpeaking
                    ? 'Alistair speaking...'
                    : fallbackRecording
                    ? 'Listening · Send Now'
                    : 'Tap to Speak'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !autoListen;
                  setAutoListen(next);
                  autoListenRef.current = next;
                  if (!next && fallbackRecording) {
                    stopActiveTurnRecorder(true);
                  }
                }}
                className={`px-3 py-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  autoListen
                    ? 'bg-slate-100 border-slate-300 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                Auto-Listen: {autoListen ? 'On' : 'Off'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMuted(!muted)}
              disabled={status !== 'live'}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                muted
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
              } disabled:opacity-50`}
            >
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
            </button>
          )}

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Volume2 className="w-3.5 h-3.5" />
            <span>Band {targetBand.toFixed(1)}</span>
          </div>

          <button
            type="button"
            onClick={() => onClose(lines)}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-red-800 text-white rounded-lg hover:bg-red-900 transition-colors cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
            <span>End Call</span>
          </button>
        </div>
      </div>
    </div>
  );
};
