import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Loader2,
  Newspaper,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import type {
  GeneratedPracticePrompt,
  NewsArticleDigest,
  PracticeAttempt,
  PracticeEvaluation,
  PracticeModule,
  VocabItem,
} from '../../shared/types.ts';
import { playBritishSpeech } from '../lib/audio.ts';
import { VoiceRecorderButton } from './VoiceRecorderButton.tsx';

interface SkillsStudioProps {
  targetBand: number;
  newsArticles: NewsArticleDigest[];
  attempts: PracticeAttempt[];
  onSaveAttempt: (attempt: Omit<PracticeAttempt, 'id' | 'createdAtMs'>) => void;
  onSaveVocab: (item: Omit<VocabItem, 'id' | 'createdAtMs'>) => void;
}

const MODULES: { id: PracticeModule; label: string }[] = [
  { id: 'speaking', label: 'Speaking' },
  { id: 'writing', label: 'Writing' },
  { id: 'listening', label: 'Listening' },
  { id: 'reading', label: 'Reading' },
  { id: 'translation', label: 'Translation' },
];

const STARTER_SPEAKING_DRILL: GeneratedPracticePrompt = {
  module: 'speaking',
  title: 'IELTS Part 2 & 3: Transformative Public Infrastructure',
  instructionsEn:
    'Speak for 2 minutes covering every bullet point below, then tackle why governments debate mega-projects versus grassroots education.',
  instructionsBn:
    'নিচের প্রতিটি পয়েন্ট মিলিয়ে ২ মিনিট ইংরেজিতে বলো। চেষ্টা করো Band 8–9 মানের শব্দ (যেমন: pivotal, alleviate, long-term dividends) ব্যবহার করতে।',
  cueCardBullets: [
    'Describe a recent public transport or urban development project in your city or abroad.',
    'Explain what problem it aimed to resolve and how citizens reacted.',
    'Evaluate whether its economic benefits outweigh the environmental or financial costs.',
  ],
  targetBand: 9.0,
};

export const SkillsStudio: React.FC<SkillsStudioProps> = ({
  targetBand,
  newsArticles,
  attempts,
  onSaveAttempt,
  onSaveVocab,
}) => {
  const [activeModule, setActiveModule] = useState<PracticeModule>('speaking');
  const [topicSeed, setTopicSeed] = useState('');
  const [drill, setDrill] = useState<GeneratedPracticePrompt | null>(STARTER_SPEAKING_DRILL);
  const [loadingDrill, setLoadingDrill] = useState(false);
  const drillCacheRef = useRef<Partial<Record<PracticeModule, GeneratedPracticePrompt>>>({
    speaking: STARTER_SPEAKING_DRILL,
  });

  const [userResponse, setUserResponse] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<PracticeEvaluation | null>(null);

  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [showQuizResults, setShowQuizResults] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [prepSeconds, setPrepSeconds] = useState(0);
  const [prepRunning, setPrepRunning] = useState(false);
  const [audioRate, setAudioRate] = useState<number>(1.0);
  const [speakingAudio, setSpeakingAudio] = useState(false);
  const [showNewsPicker, setShowNewsPicker] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!prepRunning || prepSeconds <= 0) {
      if (prepSeconds <= 0 && prepRunning) setPrepRunning(false);
      return;
    }
    const timer = window.setInterval(() => {
      setPrepSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [prepRunning, prepSeconds]);

  useEffect(() => {
    const cached = drillCacheRef.current[activeModule];
    if (cached && !topicSeed.trim()) {
      setDrill(cached);
      setEvaluation(null);
      setUserResponse('');
      setSelectedAnswers({});
      setShowQuizResults(false);
      setShowTranscript(false);
      return;
    }
    loadNewDrill(activeModule);
  }, [activeModule]);

  async function loadNewDrill(mod: PracticeModule) {
    setLoadingDrill(true);
    setErrorMsg('');
    setEvaluation(null);
    setUserResponse('');
    setSelectedAnswers({});
    setShowQuizResults(false);
    setShowTranscript(false);
    setPrepRunning(false);
    setPrepSeconds(0);
    try {
      const res = await fetch('/api/practice/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module: mod, targetBand, topicSeed }),
      });
      const data = (await res.json()) as GeneratedPracticePrompt & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to generate IELTS drill.');
      drillCacheRef.current[mod] = data;
      setDrill(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load practice module.');
    } finally {
      setLoadingDrill(false);
    }
  }

  async function handleEvaluate() {
    if (!drill || !userResponse.trim() || evaluating) return;
    setEvaluating(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/practice/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          module: activeModule,
          promptTitle: drill.title,
          userResponse: userResponse.trim(),
          targetBand,
        }),
      });
      const data = (await res.json()) as PracticeEvaluation & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Evaluation failed.');
      setEvaluation(data);
      onSaveAttempt({
        module: activeModule,
        promptTitle: drill.title,
        userResponse: userResponse.trim(),
        bandScore: data.bandScore,
        lexicalFeedback: data.feedbackEn,
        upgradedModelAnswer: data.upgradedModelAnswer,
        banglaExplanation: data.banglaExplanation,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to score submission.');
    } finally {
      setEvaluating(false);
    }
  }

  const wordCount = userResponse.trim() ? userResponse.trim().split(/\s+/).length : 0;

  return (
    <div className="space-y-8">
      {/* Module Selector Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {MODULES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setActiveModule(m.id)}
              className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeModule === m.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={topicSeed}
            onChange={(e) => setTopicSeed(e.target.value)}
            placeholder="Optional topic (e.g. Urban Transport, AI)"
            className="px-3.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 w-60"
          />
          <button
            type="button"
            onClick={() => loadNewDrill(activeModule)}
            disabled={loadingDrill}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {loadingDrill ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>New {activeModule} Drill</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {/* Active Drill Workspace */}
      {loadingDrill ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 flex items-center justify-center gap-3 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Coach Alistair is preparing a fresh British IELTS {activeModule} task...</span>
        </div>
      ) : drill ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Stage: Prompt / Passage / Audio */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 capitalize">
                  {activeModule} Practice · Target Band {drill.targetBand.toFixed(1)}
                </p>
                <h2 className="text-xl font-semibold text-slate-900 mt-1">{drill.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSpeakingAudio(true);
                  playBritishSpeech(
                    drill.passageOrScript || drill.instructionsEn,
                    {
                      rate: audioRate,
                      onEnd: () => setSpeakingAudio(false),
                    }
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-800 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{speakingAudio ? 'Playing UK Audio...' : 'Play British Audio'}</span>
              </button>
            </div>

            <p className="text-sm text-slate-700 leading-relaxed">{drill.instructionsEn}</p>
            <p className="text-xs text-slate-500 leading-relaxed border-b border-slate-100 pb-4">
              {drill.instructionsBn}
            </p>

            {/* Speaking Cue Card + Timer */}
            {activeModule === 'speaking' && (
              <div className="space-y-4">
                {drill.cueCardBullets && drill.cueCardBullets.length > 0 && (
                  <ul className="space-y-2 bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-800 list-disc pl-8">
                    {drill.cueCardBullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}
                <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <Clock className="w-4 h-4" />
                    <span>1-Minute Preparation Timer</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      00:{prepSeconds.toString().padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPrepSeconds(60);
                        setPrepRunning(true);
                      }}
                      className="px-3 py-1 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                    >
                      Start 60s
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Listening Audio Controls */}
            {activeModule === 'listening' && drill.passageOrScript && (
              <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">
                    BBC / Oxford Listening Recording
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAudioRate(audioRate === 1.0 ? 0.88 : 1.0)}
                      className="px-2.5 py-1 text-xs font-mono border border-slate-300 bg-white rounded-md text-slate-700 cursor-pointer"
                    >
                      {audioRate === 1.0 ? '1.0x Speed' : '0.88x Slower'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTranscript(!showTranscript)}
                      className="px-2.5 py-1 text-xs font-medium border border-slate-300 bg-white rounded-md text-slate-700 cursor-pointer"
                    >
                      {showTranscript ? 'Hide Transcript' : 'Show Transcript'}
                    </button>
                  </div>
                </div>
                {showTranscript && (
                  <p className="text-sm text-slate-700 leading-relaxed pt-2 border-t border-slate-200">
                    {drill.passageOrScript}
                  </p>
                )}
              </div>
            )}

            {/* Reading Passage */}
            {activeModule === 'reading' && drill.passageOrScript && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-5 text-sm text-slate-800 leading-relaxed max-h-[380px] overflow-y-auto">
                {drill.passageOrScript}
              </div>
            )}

            {/* Translation Prompts */}
            {activeModule === 'translation' && drill.translationItems && (
              <div className="space-y-3">
                {drill.translationItems.map((item, idx) => (
                  <div key={item.id} className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5">
                    <p className="text-xs font-medium text-slate-500">
                      Item {idx + 1} · {item.direction === 'bn-to-en' ? 'Bangla → British English' : 'English → Natural Bangla'}
                    </p>
                    <p className="text-sm font-medium text-slate-900">{item.sourceText}</p>
                    <p className="text-xs text-slate-500">{item.contextNote}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Stage: Interactive Questions OR Writing / Speaking / Translation Response */}
          <div className="lg:col-span-6 space-y-6">
            {(activeModule === 'listening' || activeModule === 'reading') && drill.questions ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <h3 className="text-base font-semibold text-slate-900">Comprehension Questions</h3>
                <div className="space-y-5">
                  {drill.questions.map((q, idx) => {
                    const userChoice = selectedAnswers[q.id] || '';
                    const isCorrect =
                      userChoice.trim().toLowerCase() === q.answerKey.trim().toLowerCase();
                    return (
                      <div key={q.id} className="space-y-2 pb-4 border-b border-slate-100 last:border-b-0">
                        <p className="text-sm font-medium text-slate-900">
                          {idx + 1}. {q.question}
                        </p>
                        {q.options && q.options.length > 0 ? (
                          <div className="space-y-1.5">
                            {q.options.map((opt) => (
                              <label
                                key={opt}
                                className={`flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg border cursor-pointer transition-colors ${
                                  userChoice === opt
                                    ? 'border-slate-900 bg-slate-50 text-slate-900 font-medium'
                                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={q.id}
                                  value={opt}
                                  checked={userChoice === opt}
                                  onChange={() =>
                                    setSelectedAnswers((prev) => ({ ...prev, [q.id]: opt }))
                                  }
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={userChoice}
                            onChange={(e) =>
                              setSelectedAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            placeholder="Type your answer (e.g. TRUE / FALSE / NOT GIVEN)..."
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                          />
                        )}

                        {showQuizResults && (
                          <div className="pt-2 text-xs space-y-1">
                            <p className={isCorrect ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                              {isCorrect ? 'Correct' : `Expected Answer: ${q.answerKey}`}
                            </p>
                            <p className="text-slate-600">{q.explanationEn}</p>
                            <p className="text-slate-500">{q.explanationBn}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setShowQuizResults(true)}
                  className="w-full px-4 py-2.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Check Answers &amp; View Explanations
                </button>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900">Your Response</h3>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      {wordCount} words
                    </span>
                    {activeModule === 'writing' && newsArticles.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowNewsPicker(!showNewsPicker)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                      >
                        <Newspaper className="w-3.5 h-3.5" />
                        <span>Insert News Evidence</span>
                      </button>
                    )}
                  </div>
                </div>

                {showNewsPicker && newsArticles.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2 max-h-44 overflow-y-auto">
                    <p className="text-xs font-medium text-slate-600">
                      Click any collected BBC/CNN/Daily Star sentence to insert into your essay:
                    </p>
                    {newsArticles.flatMap((art) =>
                      art.keySentences.slice(0, 2).map((s, idx) => (
                        <button
                          key={`${art.id}-${idx}`}
                          type="button"
                          onClick={() => {
                            setUserResponse((prev) => (prev ? `${prev} ${s}` : s));
                            setShowNewsPicker(false);
                          }}
                          className="block w-full text-left text-xs text-slate-700 hover:text-slate-900 p-2 bg-white border border-slate-200 rounded-md cursor-pointer"
                        >
                          <span className="font-medium text-slate-900">{art.outlet}:</span> {s}
                        </button>
                      ))
                    )}
                  </div>
                )}

                <textarea
                  rows={8}
                  value={userResponse}
                  onChange={(e) => setUserResponse(e.target.value)}
                  placeholder={
                    activeModule === 'translation'
                      ? 'Write your translations numbered 1, 2, 3...'
                      : 'Speak using the microphone or type your response in English...'
                  }
                  className="w-full px-4 py-3 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 leading-relaxed focus:outline-none focus:border-slate-900"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <VoiceRecorderButton
                    label="Speak Response"
                    onTranscript={(t) => setUserResponse((prev) => (prev ? `${prev} ${t}` : t))}
                    onError={setErrorMsg}
                  />
                  <button
                    type="button"
                    onClick={handleEvaluate}
                    disabled={evaluating || !userResponse.trim()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-red-800 text-white rounded-lg hover:bg-red-900 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {evaluating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Evaluate &amp; Upgrade to Band {targetBand.toFixed(1)}+</span>
                  </button>
                </div>
                {errorMsg && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {errorMsg}
                  </p>
                )}
              </div>
            )}

            {/* Evaluation Result Panel */}
            {evaluation && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <p className="text-xs text-slate-500">Estimated Score</p>
                    <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums">
                      Band {evaluation.bandScore.toFixed(1)}
                    </p>
                  </div>
                  <div className="grid grid-cols-4 gap-3 text-center text-xs">
                    <div>
                      <p className="text-slate-500">Task</p>
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {evaluation.taskScore.toFixed(1)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Coherence</p>
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {evaluation.coherenceScore.toFixed(1)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Lexical</p>
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {evaluation.lexicalScore.toFixed(1)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Grammar</p>
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {evaluation.grammarScore.toFixed(1)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 text-sm text-slate-700 leading-relaxed">
                  <p>{evaluation.feedbackEn}</p>
                  <p className="text-xs text-slate-600 pt-1">{evaluation.banglaExplanation}</p>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-red-800">Band 8.0+ British Model Rewrite</p>
                    <button
                      type="button"
                      onClick={() => playBritishSpeech(evaluation.upgradedModelAnswer)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Listen</span>
                    </button>
                  </div>
                  <p className="text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">
                    {evaluation.upgradedModelAnswer}
                  </p>
                </div>

                {evaluation.vocabUpgrades.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-600">Key Vocabulary Upgrades</p>
                    {evaluation.vocabUpgrades.map((u, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 py-2 border-t border-slate-100 text-xs"
                      >
                        <div>
                          <span className="line-through text-slate-400 mr-2">{u.original}</span>
                          <span className="font-medium text-slate-900">{u.upgraded}</span>
                          <span className="text-slate-500 ml-2">({u.meaningBn})</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveVocab({
                              wordOrPhrase: u.upgraded,
                              upgradedFrom: u.original,
                              meaningEn: `Upgraded from "${u.original}"`,
                              meaningBn: u.meaningBn,
                              exampleSentence: u.example,
                              sourceOutlet: `${activeModule} Practice`,
                              masteryLevel: 'learning',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Recent Practice History */}
      {attempts.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">Recent Evaluated Practice</h3>
          <div className="divide-y divide-slate-100">
            {attempts.slice(0, 5).map((att) => (
              <div key={att.id} className="py-3 flex flex-wrap items-center justify-between gap-4 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{att.promptTitle}</p>
                  <p className="text-xs text-slate-500 capitalize">
                    {att.module} · {new Date(att.createdAtMs).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-900 tabular-nums">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>Band {att.bandScore.toFixed(1)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
