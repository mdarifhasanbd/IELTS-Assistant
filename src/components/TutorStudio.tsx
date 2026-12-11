import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Loader2, Phone, Send, Volume2, VolumeX } from 'lucide-react';
import type { LanguagePref, TutorMessage, VocabItem, VocabUpgrade } from '../../shared/types.ts';
import { playBritishSpeech, stopBritishSpeech } from '../lib/audio.ts';
import { VoiceRecorderButton } from './VoiceRecorderButton.tsx';

interface TutorStudioProps {
  messages: TutorMessage[];
  languagePref: LanguagePref;
  activeNewsContext: string;
  onClearNewsContext: () => void;
  onSendMessage: (text: string) => Promise<void>;
  onSaveVocab: (item: Omit<VocabItem, 'id' | 'createdAtMs'>) => void;
  onStartVoiceCall: () => void;
}

export const TutorStudio: React.FC<TutorStudioProps> = ({
  messages,
  languagePref,
  activeNewsContext,
  onClearNewsContext,
  onSendMessage,
  onSaveVocab,
  onStartVoiceCall,
}) => {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [savedTerms, setSavedTerms] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastCoachIdRef = useRef<string | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
    const latest = messages[messages.length - 1];
    if (
      autoSpeak &&
      latest &&
      latest.role === 'coach' &&
      lastCoachIdRef.current !== null &&
      lastCoachIdRef.current !== latest.id
    ) {
      handleSpeak(latest.id, latest.text);
    }
    if (latest && latest.role === 'coach') {
      lastCoachIdRef.current = latest.id;
    }
  }, [messages, autoSpeak]);

  function handleSpeak(id: string, text: string) {
    if (speakingId === id) {
      stopBritishSpeech();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(id);
    playBritishSpeech(text, {
      onEnd: () => setSpeakingId((curr) => (curr === id ? null : curr)),
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || sending) return;
    const text = input.trim();
    setInput('');
    setErrorMsg('');
    setSending(true);
    try {
      await onSendMessage(text);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Coach Alistair.');
    } finally {
      setSending(false);
    }
  }

  function handleSaveUpgrade(u: VocabUpgrade) {
    onSaveVocab({
      wordOrPhrase: u.upgraded,
      upgradedFrom: u.original,
      meaningEn: `Band 7.5+ upgrade for "${u.original}"`,
      meaningBn: u.meaningBn,
      exampleSentence: u.example,
      sourceOutlet: 'Tutor Upgrade',
      masteryLevel: 'learning',
    });
    setSavedTerms((prev) => ({ ...prev, [u.upgraded]: true }));
  }

  const starterPrompts = [
    'Check in on my daily progress and give me a quick speaking question.',
    'Today I saw news about climate change and traffic in Dhaka, it is very bad.',
    'Ask me a difficult IELTS Writing Task 2 question and help me brainstorm.',
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Main Conversation Stream */}
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[640px]">
        {/* Header Bar inside Card */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Coach Alistair Finch
            </h1>
            <p className="text-xs text-slate-500">
              British Accent IELTS Examiner · Automatic Band 7+ Corrections · English &amp; বাংলা
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onStartVoiceCall}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium bg-red-800 text-white rounded-lg hover:bg-red-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Voice Call</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopBritishSpeech();
                setAutoSpeak(!autoSpeak);
              }}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{autoSpeak ? 'Auto-Speak UK Voice: On' : 'Auto-Speak: Off'}</span>
            </button>
          </div>
        </div>

        {/* Active News Context Banner */}
        {activeNewsContext && (
          <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4">
            <p className="text-xs text-slate-700 truncate">
              Discussing News Topic: <span className="font-medium text-slate-900">{activeNewsContext}</span>
            </p>
            <button
              type="button"
              onClick={onClearNewsContext}
              className="text-xs text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear Topic
            </button>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 p-6 space-y-6 overflow-y-auto max-h-[540px]">
          {messages.map((msg) => {
            const isCoach = msg.role === 'coach';
            return (
              <div key={msg.id} className="space-y-3">
                <div className={`flex flex-col ${isCoach ? 'items-start' : 'items-end'}`}>
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
                    <span className="font-medium text-slate-700">
                      {isCoach ? 'Coach Alistair' : 'Arif Hasan'}
                    </span>
                    {msg.topicTag && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{msg.topicTag}</span>
                      </>
                    )}
                    {msg.detectedBand !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          Estimated Band {msg.detectedBand.toFixed(1)}
                        </span>
                      </>
                    )}
                  </div>

                  <div
                    className={`max-w-2xl rounded-xl px-5 py-4 text-sm leading-relaxed ${
                      isCoach
                        ? 'bg-slate-50 border border-slate-200 text-slate-900'
                        : 'bg-slate-900 text-white'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.text}</p>

                    {isCoach && languagePref !== 'english' && msg.banglaNote && (
                      <p className="mt-3 pt-3 border-t border-slate-200 text-xs text-slate-600 leading-relaxed">
                        {msg.banglaNote}
                      </p>
                    )}

                    {isCoach && (
                      <div className="mt-3 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleSpeak(msg.id, msg.text)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>{speakingId === msg.id ? 'Stop British Audio' : 'Hear British Accent'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Automatic Band 7+ Upgrade Card when Coach refines Arif's phrasing */}
                {isCoach && msg.upgradedVersion && (
                  <div className="max-w-2xl bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-red-800">
                        Band 7.5–8.5 British Upgrade · Stronger Lexical Resource
                      </p>
                      <button
                        type="button"
                        onClick={() => handleSpeak(`${msg.id}-up`, msg.upgradedVersion || '')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>{speakingId === `${msg.id}-up` ? 'Playing...' : 'Pronounce Upgrade'}</span>
                      </button>
                    </div>

                    <p className="text-sm font-medium text-slate-900 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                      “{msg.upgradedVersion}”
                    </p>

                    {msg.correctionReason && (
                      <p className="text-xs text-slate-600 leading-relaxed">{msg.correctionReason}</p>
                    )}

                    {msg.vocabUpgrades && msg.vocabUpgrades.length > 0 && (
                      <div className="pt-2 space-y-2">
                        {msg.vocabUpgrades.map((u, idx) => (
                          <div
                            key={`${u.upgraded}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-3 py-2 border-t border-slate-100 text-xs"
                          >
                            <div className="space-y-0.5">
                              <p className="text-slate-900 font-medium">
                                <span className="text-slate-400 line-through mr-2">{u.original}</span>
                                <span>{u.upgraded}</span>
                                <span className="text-slate-500 font-normal ml-2">({u.meaningBn})</span>
                              </p>
                              <p className="text-slate-500">{u.example}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSaveUpgrade(u)}
                              disabled={savedTerms[u.upgraded]}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <BookmarkPlus className="w-3.5 h-3.5" />
                              <span>{savedTerms[u.upgraded] ? 'Saved' : 'Save Word'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Coach Alistair is evaluating your English and preparing a British response...</span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 space-y-3">
          <div className="flex flex-wrap gap-2">
            {starterPrompts.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setInput(p)}
                className="text-xs text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors text-left cursor-pointer"
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Write in English (or Bangla if stuck) — Alistair will correct below Band 7..."
              className="flex-1 px-4 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
            />
            <div className="flex items-center gap-2 shrink-0">
              <VoiceRecorderButton
                label="Speak"
                onTranscript={(t) => setInput((prev) => (prev ? `${prev} ${t}` : t))}
                onError={setErrorMsg}
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </div>
          </div>
          {errorMsg && <p className="text-xs text-red-700">{errorMsg}</p>}
        </form>
      </div>

      {/* Side Reference Card */}
      <aside className="lg:col-span-4 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">How Band 7+ Coaching Works</h2>
          <ul className="space-y-2.5 text-sm text-slate-600 leading-relaxed">
            <li>
              <span className="font-medium text-slate-900">Speak or Type Freely:</span> Reply in English whenever you can. If you get stuck, write in Bangla or Banglish.
            </li>
            <li>
              <span className="font-medium text-slate-900">Automatic Upgrades:</span> Basic words (below Band 7.0) are highlighted and rewritten into natural British academic phrasing.
            </li>
            <li>
              <span className="font-medium text-slate-900">British Accent Shadowing:</span> Press Hear British Accent and repeat the upgraded sentence aloud to build natural RP rhythm.
            </li>
          </ul>
        </div>
      </aside>
    </div>
  );
};
