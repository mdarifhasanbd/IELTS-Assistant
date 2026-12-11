import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, PhoneOff, Volume2, X } from 'lucide-react';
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

export const LiveCallModal: React.FC<LiveCallModalProps> = ({
  open,
  targetBand,
  languagePref,
  activeTopic = '',
  onClose,
}) => {
  const [status, setStatus] = useState<'connecting' | 'live' | 'fallback' | 'error'>('connecting');
  const [muted, setMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lines, setLines] = useState<CallTranscriptLine[]>([]);
  const [errorText, setErrorText] = useState('');
  const [fallbackRecording, setFallbackRecording] = useState(false);
  const [fallbackBusy, setFallbackBusy] = useState(false);

  const mutedRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const fallbackRecorderRef = useRef<MediaRecorder | null>(null);
  const fallbackChunksRef = useRef<BlobPart[]>([]);
  const linesRef = useRef<CallTranscriptLine[]>([]);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    if (!open) return;

    setStatus('connecting');
    setMuted(false);
    mutedRef.current = false;
    setElapsedSec(0);
    setLines([]);
    setErrorText('');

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
      if (outputCtxRef.current) {
        nextStartTimeRef.current = outputCtxRef.current.currentTime;
      }
    }

    function schedulePcmAudio(base64Pcm: string) {
      const outCtx = outputCtxRef.current;
      if (!outCtx) return;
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

    async function startLiveCall() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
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
            setStatus('fallback');
          }
        }, 5000);

        ws.onopen = () => {
          window.clearTimeout(wsTimeout);
          if (cancelled) return;
          setStatus('live');

          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          // Keep mic processor silent locally while streaming 16kHz PCM to Gemini Live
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
              setStatus('fallback');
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
            setStatus('fallback');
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

    startLiveCall();

    return () => {
      cancelled = true;
      window.clearInterval(timer);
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
  }, [open, targetBand, languagePref, activeTopic]);

  async function toggleFallbackTurn() {
    if (fallbackRecording && fallbackRecorderRef.current) {
      fallbackRecorderRef.current.stop();
      setFallbackRecording(false);
      return;
    }
    if (!streamRef.current) return;
    const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
    const rec = new MediaRecorder(streamRef.current, { mimeType });
    fallbackChunksRef.current = [];
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) fallbackChunksRef.current.push(ev.data);
    };
    rec.onstop = async () => {
      const blob = new Blob(fallbackChunksRef.current, { type: mimeType });
      if (blob.size < 400) return;
      setFallbackBusy(true);
      try {
        const audioBase64 = await blobToBase64(blob);
        const trRes = await fetch('/api/tutor/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64, mimeType }),
        });
        const trData = (await trRes.json()) as { transcript?: string };
        const userText = (trData.transcript || '').trim();
        if (!userText) return;

        setLines((prev) => [...prev, { id: `u_${Date.now()}`, speaker: 'Arif', text: userText }]);

        const chatRes = await fetch('/api/tutor/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: userText,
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
          upgradedVersion?: string;
          spokenScript?: string;
        };
        const reply = chatData.replyEn || '';
        setLines((prev) => [
          ...prev,
          { id: `c_${Date.now()}`, speaker: 'Coach Alistair', text: reply },
        ]);
        if (chatData.spokenScript || reply) {
          await playBritishSpeech(chatData.spokenScript || reply);
        }
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : 'Voice turn failed.');
      } finally {
        setFallbackBusy(false);
      }
    };
    fallbackRecorderRef.current = rec;
    rec.start();
    setFallbackRecording(true);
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
                  ? `Turn-Based Voice Call · ${mins}:${secs}`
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

          {lines.length === 0 && status === 'live' && (
            <p className="text-xs text-slate-500 text-center py-8">
              Connected. Speak naturally in English (or Bangla if stuck)—Coach Alistair is listening.
            </p>
          )}

          {status === 'fallback' && lines.length === 0 && (
            <p className="text-xs text-slate-600 text-center py-6">
              Real-time streaming switched to Turn-Based Voice Call mode. Press “Tap to Speak” below to talk with Coach Alistair.
            </p>
          )}

          {lines.map((line) => (
            <div
              key={line.id}
              className={`flex flex-col ${line.speaker === 'Arif' ? 'items-end' : 'items-start'}`}
            >
              <span className="text-[11px] font-medium text-slate-500 mb-1">{line.speaker}</span>
              <div
                className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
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

        {/* Bottom Call Controls */}
        <div className="px-6 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          {status === 'fallback' ? (
            <button
              type="button"
              onClick={toggleFallbackTurn}
              disabled={fallbackBusy}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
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
                  : fallbackRecording
                  ? 'Stop & Send Turn'
                  : 'Tap to Speak'}
              </span>
            </button>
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
            <span>Band {targetBand.toFixed(1)} Coaching</span>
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
