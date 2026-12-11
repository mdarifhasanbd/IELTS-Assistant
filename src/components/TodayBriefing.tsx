import React, { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Loader2,
  Phone,
  RefreshCw,
  Send,
  Volume2,
  BookOpen,
} from 'lucide-react';
import type {
  DailyTask,
  LanguagePref,
  UserProfile,
  VocabItem,
} from '../../shared/types.ts';
import { playBritishSpeech } from '../lib/audio.ts';
import { VoiceRecorderButton } from './VoiceRecorderButton.tsx';

interface TodayBriefingProps {
  profile: UserProfile;
  tasks: DailyTask[];
  vocabCount: number;
  checkInEn: string;
  checkInBn: string;
  wordOfTheDay: {
    term: string;
    upgradedFrom: string;
    meaningEn: string;
    meaningBn: string;
    exampleSentence: string;
  } | null;
  generatingPlan: boolean;
  onGeneratePlan: () => void;
  onQuickTutorReply: (text: string) => Promise<void>;
  onCompleteTask: (task: DailyTask, submission: string) => Promise<void>;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onEnableNotifications: () => Promise<void>;
  onSaveVocab: (item: Omit<VocabItem, 'id' | 'createdAtMs'>) => void;
  onNavigate: (tab: 'tutor' | 'skills' | 'news' | 'vocab') => void;
  onStartVoiceCall: () => void;
}

export const TodayBriefing: React.FC<TodayBriefingProps> = ({
  profile,
  tasks,
  vocabCount,
  checkInEn,
  checkInBn,
  wordOfTheDay,
  generatingPlan,
  onGeneratePlan,
  onQuickTutorReply,
  onCompleteTask,
  onUpdateProfile,
  onEnableNotifications,
  onSaveVocab,
  onNavigate,
  onStartVoiceCall,
}) => {
  const [quickReply, setQuickReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [taskAnswer, setTaskAnswer] = useState('');
  const [submittingTaskId, setSubmittingTaskId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const completedCount = tasks.filter((t) => t.status === 'completed').length;

  async function handleQuickReplySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!quickReply.trim() || sendingReply) return;
    setSendingReply(true);
    setErrorMsg('');
    try {
      const text = quickReply.trim();
      setQuickReply('');
      await onQuickTutorReply(text);
      onNavigate('tutor');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setSendingReply(false);
    }
  }

  async function handleTaskSubmit(task: DailyTask) {
    if (!taskAnswer.trim() || submittingTaskId) return;
    setSubmittingTaskId(task.id);
    setErrorMsg('');
    try {
      await onCompleteTask(task, taskAnswer.trim());
      setTaskAnswer('');
      setActiveTaskId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not evaluate task.');
    } finally {
      setSubmittingTaskId(null);
    }
  }

  function handleSpeak(id: string, text: string) {
    setSpeakingId(id);
    playBritishSpeech(text, {
      onEnd: () => setSpeakingId((curr) => (curr === id ? null : curr)),
    });
  }

  return (
    <div className="space-y-8">
      {/* 2-Column Editorial Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 md:p-8 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <p className="text-xs font-medium text-slate-500">
                Daily Check-In · Coach Alistair Finch · Oxford RP Tutor
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onStartVoiceCall}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-800 rounded-lg hover:bg-red-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Call Coach</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSpeak('checkin', checkInEn)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{speakingId === 'checkin' ? 'Speaking...' : 'Listen (British)'}</span>
                </button>
              </div>
            </div>

            <h1 className="text-3xl md:text-4xl font-semibold tracking-tight text-slate-900 mb-4 leading-tight">
              Good day, {profile.displayName}. Ready for your Band {profile.targetBand.toFixed(1)} briefing?
            </h1>

            <p className="text-base text-slate-700 leading-relaxed mb-3 max-w-2xl">
              {checkInEn}
            </p>

            {profile.languagePref !== 'english' && checkInBn && (
              <p className="text-sm text-slate-600 leading-relaxed pb-5 border-b border-slate-200">
                {checkInBn}
              </p>
            )}
          </div>

          {/* Quick English Reply Box */}
          <form onSubmit={handleQuickReplySubmit} className="mt-5 space-y-3">
            <label htmlFor="daily-checkin-reply" className="block text-xs font-medium text-slate-600">
              Reply to Alistair in English — anything below Band 7 vocabulary will be upgraded automatically
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="daily-checkin-reply"
                type="text"
                value={quickReply}
                onChange={(e) => setQuickReply(e.target.value)}
                placeholder="e.g. Today I read a BBC news report, it was very good and important..."
                className="flex-1 px-4 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
              />
              <div className="flex items-center gap-2 shrink-0">
                <VoiceRecorderButton
                  label="Voice"
                  onTranscript={(t) => setQuickReply((prev) => (prev ? `${prev} ${t}` : t))}
                  onError={setErrorMsg}
                />
                <button
                  type="submit"
                  disabled={sendingReply || !quickReply.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {sendingReply ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>Reply &amp; Check</span>
                </button>
              </div>
            </div>
            {errorMsg && <p className="text-xs text-red-700">{errorMsg}</p>}
          </form>
        </div>

        <div className="lg:col-span-5 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 min-h-[280px]">
          <img
            src="/src/assets/images/coach_alistair_portrait_1797003206557.jpg"
            alt="Coach Alistair Finch in his Oxford study"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-top"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent flex flex-col justify-end p-6">
            <p className="text-xs font-medium text-slate-300 mb-1">
              Personal IELTS Mentor · English &amp; বাংলা
            </p>
            <p className="text-lg font-display font-semibold text-white">
              “Consistent daily conversation beats last-minute cramming.”
            </p>
          </div>
        </div>
      </section>

      {/* Full-Width 4-Column KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 bg-white border border-slate-200 rounded-xl p-5">
        <div className="pr-4 border-r border-slate-100 last:border-r-0">
          <p className="text-xs text-slate-500 mb-1">Target IELTS Band</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums">
            Band {profile.targetBand.toFixed(1)}
          </p>
        </div>
        <div className="pr-4 lg:border-r border-slate-100">
          <p className="text-xs text-slate-500 mb-1">Study Streak</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums">
            {profile.streakCount} {profile.streakCount === 1 ? 'Day' : 'Days'}
          </p>
        </div>
        <div className="pr-4 border-r border-slate-100">
          <p className="text-xs text-slate-500 mb-1">Daily Tasks Done</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums">
            {completedCount}/{tasks.length}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 mb-1">Saved Band 7+ Terms</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums">
            {vocabCount}
          </p>
        </div>
      </section>

      {/* Main 2-Column Body: Today's Tasks + Word of the Day & Preferences */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Tasks Column */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Today’s Training Plan</h2>
              <p className="text-sm text-slate-500">
                Complete each task below in English to earn instant Band feedback.
              </p>
            </div>
            <button
              type="button"
              onClick={onGeneratePlan}
              disabled={generatingPlan}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {generatingPlan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Refresh Daily Tasks</span>
            </button>
          </div>

          {tasks.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
              <p className="text-sm text-slate-600 mb-4">No tasks generated for today yet.</p>
              <button
                type="button"
                onClick={onGeneratePlan}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Generate Arif’s Daily Tasks
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {tasks.map((task) => {
                const isExpanded = activeTaskId === task.id;
                const isDone = task.status === 'completed';
                return (
                  <div
                    key={task.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 transition-colors"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="capitalize font-medium text-slate-700">{task.module}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">Target {task.targetBand.toFixed(1)}</span>
                          <span aria-hidden="true">·</span>
                          <span className={isDone ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                            {isDone ? 'Completed' : 'Pending'}
                          </span>
                          {task.estimatedBand !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-medium text-slate-900 tabular-nums">
                                Scored {task.estimatedBand.toFixed(1)}
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-base font-semibold text-slate-900">{task.title}</h3>
                        <p className="text-sm text-slate-600 leading-relaxed">{task.prompt}</p>
                        {profile.languagePref !== 'english' && task.banglaHint && (
                          <p className="text-xs text-slate-500 pt-1">{task.banglaHint}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSpeak(task.id, task.prompt)}
                          className="p-2 text-slate-600 hover:text-slate-900 bg-slate-100 rounded-lg transition-colors cursor-pointer"
                          title="Listen in British accent"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                        {isDone ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 px-3 py-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Done</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (task.module === 'news') {
                                onNavigate('news');
                              } else {
                                setActiveTaskId(isExpanded ? null : task.id);
                                setTaskAnswer('');
                              }
                            }}
                            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {task.module === 'news' ? 'Open News Desk' : isExpanded ? 'Close' : 'Attempt Task'}
                          </button>
                        )}
                      </div>
                    </div>

                    {isDone && task.coachFeedback && (
                      <div className="mt-4 pt-4 border-t border-slate-100 text-sm text-slate-700 space-y-1">
                        <p className="text-xs font-medium text-slate-500">Coach Alistair’s Feedback</p>
                        <p className="leading-relaxed">{task.coachFeedback}</p>
                      </div>
                    )}

                    {isExpanded && !isDone && (
                      <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
                        <textarea
                          rows={3}
                          value={taskAnswer}
                          onChange={(e) => setTaskAnswer(e.target.value)}
                          placeholder="Write or speak your English response here..."
                          className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <VoiceRecorderButton
                            label="Record Answer"
                            onTranscript={(t) => setTaskAnswer((prev) => (prev ? `${prev} ${t}` : t))}
                            onError={setErrorMsg}
                          />
                          <button
                            type="button"
                            onClick={() => handleTaskSubmit(task)}
                            disabled={submittingTaskId === task.id || !taskAnswer.trim()}
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-red-800 text-white rounded-lg hover:bg-red-900 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {submittingTaskId === task.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>Submit for Band Check</span>
                          </button>
                        </div>
                        {errorMsg && (
                          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                            {errorMsg}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Word of the Day & Daily Reminder Preferences */}
        <div className="lg:col-span-4 space-y-6">
          {wordOfTheDay && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">Daily Band 8+ Upgrade</p>
                <button
                  type="button"
                  onClick={() => handleSpeak('wotd', `${wordOfTheDay.term}. ${wordOfTheDay.exampleSentence}`)}
                  className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 rounded-md cursor-pointer"
                  title="Listen"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div>
                <p className="text-xs text-slate-500">
                  Instead of <span className="line-through">{wordOfTheDay.upgradedFrom}</span>
                </p>
                <h3 className="text-xl font-display font-semibold text-slate-900 mt-0.5">
                  {wordOfTheDay.term}
                </h3>
              </div>
              <p className="text-sm text-slate-700">{wordOfTheDay.meaningEn}</p>
              <p className="text-sm text-slate-600">{wordOfTheDay.meaningBn}</p>
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                “{wordOfTheDay.exampleSentence}”
              </p>
              <button
                type="button"
                onClick={() =>
                  onSaveVocab({
                    wordOrPhrase: wordOfTheDay.term,
                    upgradedFrom: wordOfTheDay.upgradedFrom,
                    meaningEn: wordOfTheDay.meaningEn,
                    meaningBn: wordOfTheDay.meaningBn,
                    exampleSentence: wordOfTheDay.exampleSentence,
                    sourceOutlet: 'Daily Check-In',
                    masteryLevel: 'learning',
                  })
                }
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Save to Word Bank</span>
              </button>
            </div>
          )}

          {/* Coaching & Notification Preferences */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Study Preferences &amp; Alerts</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Choose how Coach Alistair speaks and reminds you daily.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">Coach Language Mode</label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'bilingual', label: 'EN + বাংলা' },
                    { id: 'english', label: 'English' },
                    { id: 'bangla', label: 'বাংলা Tip' },
                  ] as { id: LanguagePref; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateProfile({ languagePref: opt.id })}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      profile.languagePref === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="target-band-select" className="block text-xs font-medium text-slate-700 mb-1">
                  Target Band
                </label>
                <select
                  id="target-band-select"
                  value={profile.targetBand}
                  onChange={(e) => onUpdateProfile({ targetBand: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono"
                >
                  {[6.5, 7.0, 7.5, 8.0, 8.5, 9.0].map((b) => (
                    <option key={b} value={b}>
                      Band {b.toFixed(1)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="reminder-hour-select" className="block text-xs font-medium text-slate-700 mb-1">
                  Daily Alert Hour
                </label>
                <select
                  id="reminder-hour-select"
                  value={profile.reminderHour}
                  onChange={(e) => onUpdateProfile({ reminderHour: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono"
                >
                  {[7, 8, 9, 10, 12, 16, 19, 21].map((hr) => (
                    <option key={hr} value={hr}>
                      {hr.toString().padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={onEnableNotifications}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium border border-slate-300 bg-slate-50 text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>
                {profile.notificationsEnabled
                  ? 'Notifications Active (Send Test Ping)'
                  : 'Enable Daily Check-In Notifications'}
              </span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
