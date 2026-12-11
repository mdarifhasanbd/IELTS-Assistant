import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  completeDailyTask,
  ensureUserProfile,
  loadDailyTasks,
  loadLocalStudio,
  loadMessages,
  loadNewsDigests,
  loadPracticeAttempts,
  loadVocabBank,
  saveDailyTask,
  saveLocalStudio,
  saveMessage,
  saveNewsDigest,
  savePracticeAttempt,
  saveVocabItem,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  testFirestoreConnection,
  toggleVocabMastery,
  deleteVocabItem,
  updateUserProfile,
} from './lib/firebase.ts';
import { requestStudyNotifications, sendStudyNotification } from './lib/notifications.ts';
import { TodayBriefing } from './components/TodayBriefing.tsx';
import { TutorStudio } from './components/TutorStudio.tsx';
import { SkillsStudio } from './components/SkillsStudio.tsx';
import { NewsDesk } from './components/NewsDesk.tsx';
import { WordBank } from './components/WordBank.tsx';
import { LiveCallModal } from './components/LiveCallModal.tsx';
import type {
  DailyTask,
  NewsArticleDigest,
  PracticeAttempt,
  PracticeEvaluation,
  TutorMessage,
  UserProfile,
  VocabItem,
  VocabUpgrade,
} from '../shared/types.ts';

type ActiveTab = 'today' | 'tutor' | 'skills' | 'news' | 'vocab';

const DEFAULT_PROFILE: UserProfile = {
  displayName: 'Arif Hasan',
  targetBand: 9.0,
  languagePref: 'bilingual',
  reminderHour: 9,
  notificationsEnabled: false,
  streakCount: 1,
  lastCheckInDate: new Date().toISOString().slice(0, 10),
};

const INITIAL_WELCOME_EN =
  'Morning, Arif! We are aiming for Band 9.0 mastery today. Tell me one thing you read or noticed today in English—anything below Band 7 vocabulary or lacking C2 precision I shall refine straightaway into crisp Oxford British English.';

const INITIAL_WELCOME_BN =
  'শুভ সকাল আরিফ! আমাদের লক্ষ্য IELTS Band 9.0। ইংরেজিতে ছোট্ট করে বলো আজ কী পড়লে বা কী দেখলে—Band 7-এর নিচে কোনো শব্দ বা সাধারণ বাক্য ব্যবহার করলে আমি নিজেই সেটা ঠিক করে Band 9 মানের ব্রিটিশ ইংরেজিতে সাজিয়ে দেবো।';

const INITIAL_WOTD = {
  term: 'pivotal',
  upgradedFrom: 'very important',
  meaningEn: 'Of crucial importance in relation to the development or success of something else.',
  meaningBn: 'অত্যন্ত গুরুত্বপূর্ণ বা মূল নির্ধারক (Band 8.5–9.0 একাডেমিক শব্দ)',
  exampleSentence:
    'Public investment in urban rail plays a pivotal role in alleviating traffic congestion.',
};

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function createStarterTasks(): DailyTask[] {
  const today = new Date().toISOString().slice(0, 10);
  return [
    {
      id: makeId('task'),
      dateKey: today,
      module: 'speaking',
      title: 'Two-Minute Morning Opinion (Speaking)',
      prompt:
        'Describe a recent public policy or urban change in Bangladesh or the UK that caught your attention, and explain whether you view it as beneficial.',
      banglaHint: 'সহজ বাংলা টিপ: প্রথমে বিষয়টি কী বলো, তারপর ২টি কারণ এবং নিজের মতামত দাও।',
      targetBand: 9.0,
      status: 'pending',
      createdAtMs: Date.now(),
    },
    {
      id: makeId('task'),
      dateKey: today,
      module: 'writing',
      title: 'Mini Paragraph Upgrade (Writing Task 2)',
      prompt:
        'Write 4–5 sentences on why young graduates often migrate abroad for higher studies, using at least two formal linking expressions.',
      banglaHint: 'টিপ: "many people" না লিখে "a growing proportion of graduates" ব্যবহার করার চেষ্টা করো।',
      targetBand: 9.0,
      status: 'pending',
      createdAtMs: Date.now(),
    },
    {
      id: makeId('task'),
      dateKey: today,
      module: 'translation',
      title: 'Bangla to Band 9 English Translation',
      prompt:
        'Translate into formal British English: "দ্রুত নগরায়ণের ফলে বড় শহরগুলোতে বায়ুদূষণ ও যানজট উদ্বেগজনক হারে বৃদ্ধি পাচ্ছে।"',
      banglaHint: 'টিপ: "urbanisation", "escalating", এবং "alarming rate" শব্দগুলো কাজে লাগাও।',
      targetBand: 9.0,
      status: 'pending',
      createdAtMs: Date.now(),
    },
    {
      id: makeId('task'),
      dateKey: today,
      module: 'news',
      title: 'Collect & Discuss Today’s BBC & Daily Star Digest',
      prompt:
        'Open the News Desk to gather today’s stories from BBC, CNN, UK channels, and Bangladeshi English dailies, then discuss one essay angle with Coach Alistair.',
      banglaHint: 'আজকের আসল খবরের বাক্যগুলো সেভ করে Writing Task 2-তে উদাহরণ হিসেবে ব্যবহার করো।',
      targetBand: 9.0,
      status: 'pending',
      createdAtMs: Date.now(),
    },
  ];
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [tasks, setTasks] = useState<DailyTask[]>(createStarterTasks);
  const [messages, setMessages] = useState<TutorMessage[]>([
    {
      id: 'welcome_coach_1',
      role: 'coach',
      text: INITIAL_WELCOME_EN,
      banglaNote: INITIAL_WELCOME_BN,
      topicTag: 'Daily Check-In',
      createdAtMs: Date.now(),
    },
  ]);
  const [vocab, setVocab] = useState<VocabItem[]>([]);
  const [attempts, setAttempts] = useState<PracticeAttempt[]>([]);
  const [newsArticles, setNewsArticles] = useState<NewsArticleDigest[]>([]);

  const [checkInEn, setCheckInEn] = useState(INITIAL_WELCOME_EN);
  const [checkInBn, setCheckInBn] = useState(INITIAL_WELCOME_BN);
  const [wordOfTheDay, setWordOfTheDay] = useState(INITIAL_WOTD);
  const [activeNewsContext, setActiveNewsContext] = useState('');
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [collectingNews, setCollectingNews] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const lastNotifiedDateRef = useRef<string>('');

  function showToast(msg: string) {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? '' : curr));
    }, 4500);
  }

  // Load initial local cache before auth settles
  useEffect(() => {
    testFirestoreConnection();
    const cached = loadLocalStudio();
    if (cached) {
      setProfile(cached.profile || DEFAULT_PROFILE);
      if (cached.tasks?.length) setTasks(cached.tasks);
      if (cached.messages?.length) setMessages(cached.messages);
      if (cached.vocab?.length) setVocab(cached.vocab);
      if (cached.attempts?.length) setAttempts(cached.attempts);
      if (cached.news?.length) setNewsArticles(cached.news);
    }

    const unsub = subscribeAuth(async (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (user) {
        try {
          const prof = await ensureUserProfile(user.uid, user.displayName || 'Arif Hasan');
          setProfile(prof);
          const [cloudTasks, cloudMsgs, cloudVocab, cloudAttempts, cloudNews] = await Promise.all([
            loadDailyTasks(user.uid),
            loadMessages(user.uid),
            loadVocabBank(user.uid),
            loadPracticeAttempts(user.uid),
            loadNewsDigests(user.uid),
          ]);
          if (cloudTasks.length > 0) setTasks(cloudTasks);
          if (cloudMsgs.length > 0) setMessages(cloudMsgs);
          if (cloudVocab.length > 0) setVocab(cloudVocab);
          if (cloudAttempts.length > 0) setAttempts(cloudAttempts);
          if (cloudNews.length > 0) setNewsArticles(cloudNews);
        } catch (err) {
          console.error('Failed to sync cloud profile:', err);
        }
      }
    });
    return unsub;
  }, []);

  // Persist local studio cache
  useEffect(() => {
    if (!authReady) return;
    saveLocalStudio({
      profile,
      tasks,
      messages,
      vocab,
      attempts,
      news: newsArticles,
    });
  }, [authReady, profile, tasks, messages, vocab, attempts, newsArticles]);

  // Daily proactive check-in reminder loop
  useEffect(() => {
    if (!profile.notificationsEnabled) return;
    const interval = window.setInterval(() => {
      const now = new Date();
      const todayKey = now.toISOString().slice(0, 10);
      if (
        now.getHours() === profile.reminderHour &&
        lastNotifiedDateRef.current !== todayKey
      ) {
        lastNotifiedDateRef.current = todayKey;
        sendStudyNotification(
          `Coach Alistair · Time to practise, ${profile.displayName}!`,
          'Reply in English to today’s British IELTS prompt or read a new BBC & Daily Star sentence.'
        );
      }
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [profile.notificationsEnabled, profile.reminderHour, profile.displayName]);

  async function handleSignInClick() {
    if (authUser) {
      await signOutUser();
      showToast('Signed out of cloud sync (local studio remains active).');
    } else {
      try {
        await signInWithGoogle();
        showToast('Cloud sync connected for Arif Hasan.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Sign-in cancelled.');
      }
    }
  }

  async function handleUpdateProfile(patch: Partial<UserProfile>) {
    setProfile((prev) => ({ ...prev, ...patch }));
    if (authUser) {
      await updateUserProfile(authUser.uid, patch);
    }
  }

  async function handleEnableNotifications() {
    const permission = await requestStudyNotifications();
    if (permission === 'granted') {
      await handleUpdateProfile({ notificationsEnabled: true });
      sendStudyNotification(
        `Coach Alistair · Ready for Arif Hasan`,
        'Daily check-in alerts are active! Remember to learn one new Band 8 phrase and read today’s news.'
      );
      showToast('Daily browser check-in notifications enabled.');
    } else if (permission === 'unsupported') {
      showToast('Browser notifications are not supported in this browser.');
    } else {
      showToast('Notification permission was blocked by browser settings.');
    }
  }

  async function handleGenerateDailyPlan() {
    setGeneratingPlan(true);
    try {
      const res = await fetch('/api/daily/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetBand: profile.targetBand,
          completedCount: tasks.filter((t) => t.status === 'completed').length,
          streakCount: profile.streakCount,
        }),
      });
      const data = (await res.json()) as {
        checkInGreetingEn?: string;
        checkInGreetingBn?: string;
        dailyWordOfTheDay?: typeof INITIAL_WOTD;
        tasks?: {
          module: DailyTask['module'];
          title: string;
          prompt: string;
          banglaHint: string;
          targetBand: number;
        }[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not generate daily plan.');

      if (data.checkInGreetingEn) setCheckInEn(data.checkInGreetingEn);
      if (data.checkInGreetingBn) setCheckInBn(data.checkInGreetingBn);
      if (data.dailyWordOfTheDay) setWordOfTheDay(data.dailyWordOfTheDay);

      if (data.tasks && data.tasks.length > 0) {
        const today = new Date().toISOString().slice(0, 10);
        const created: DailyTask[] = data.tasks.map((t) => ({
          id: makeId('task'),
          dateKey: today,
          module: t.module,
          title: t.title,
          prompt: t.prompt,
          banglaHint: t.banglaHint,
          targetBand: t.targetBand || profile.targetBand,
          status: 'pending',
          createdAtMs: Date.now(),
        }));
        setTasks(created);
        if (authUser) {
          await Promise.all(created.map((task) => saveDailyTask(authUser.uid, task)));
        }
      }
      showToast('Fresh daily IELTS training plan generated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to refresh daily tasks.');
    } finally {
      setGeneratingPlan(false);
    }
  }

  async function handleSendMessage(text: string) {
    const userMsg: TutorMessage = {
      id: makeId('msg_u'),
      role: 'user',
      text,
      createdAtMs: Date.now(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (authUser) saveMessage(authUser.uid, userMsg).catch(console.error);

    const res = await fetch('/api/tutor/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        history: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        languagePref: profile.languagePref,
        targetBand: profile.targetBand,
        newsContext: activeNewsContext,
      }),
    });
    const data = (await res.json()) as {
      replyEn: string;
      banglaNote: string;
      detectedBand: number;
      needsUpgrade: boolean;
      upgradedVersion: string;
      correctionReason: string;
      topicTag: string;
      vocabUpgrades: VocabUpgrade[];
      error?: string;
    };
    if (!res.ok) throw new Error(data.error || 'Tutor request failed.');

    const coachMsg: TutorMessage = {
      id: makeId('msg_c'),
      role: 'coach',
      text: data.replyEn,
      banglaNote: data.banglaNote,
      detectedBand: data.detectedBand,
      upgradedVersion: data.needsUpgrade ? data.upgradedVersion : undefined,
      correctionReason: data.needsUpgrade ? data.correctionReason : undefined,
      vocabUpgrades: data.vocabUpgrades,
      topicTag: data.topicTag,
      createdAtMs: Date.now(),
    };

    setMessages((prev) => [...prev, coachMsg]);
    if (authUser) saveMessage(authUser.uid, coachMsg).catch(console.error);
  }

  async function handleCompleteTask(task: DailyTask, submission: string) {
    const mod = task.module === 'news' ? 'writing' : task.module;
    const res = await fetch('/api/practice/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: mod,
        promptTitle: task.title,
        userResponse: submission,
        targetBand: task.targetBand,
      }),
    });
    const evalData = (await res.json()) as PracticeEvaluation & { error?: string };
    if (!res.ok) throw new Error(evalData.error || 'Could not evaluate task.');

    const feedback = `${evalData.feedbackEn} (${evalData.banglaExplanation})`;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              status: 'completed',
              userSubmission: submission,
              coachFeedback: feedback,
              estimatedBand: evalData.bandScore,
            }
          : t
      )
    );
    if (authUser) {
      await completeDailyTask(authUser.uid, task.id, submission, feedback, evalData.bandScore);
    }
    showToast(`Task scored Band ${evalData.bandScore.toFixed(1)} — great work, Arif!`);
  }

  async function handleCollectNews(topic: string) {
    setCollectingNews(true);
    try {
      const res = await fetch('/api/news/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outlets: ['BBC News', 'CNN', 'The Guardian', 'Sky News UK', 'The Daily Star', 'Dhaka Tribune'],
          topic,
        }),
      });
      const data = (await res.json()) as {
        articles?: Omit<NewsArticleDigest, 'id' | 'dateKey' | 'createdAtMs'>[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'News collection failed.');

      const today = new Date().toISOString().slice(0, 10);
      const formatted: NewsArticleDigest[] = (data.articles || []).map((a) => ({
        ...a,
        id: makeId('news'),
        dateKey: today,
        createdAtMs: Date.now(),
      }));
      setNewsArticles((prev) => [...formatted, ...prev].slice(0, 16));
      if (authUser) {
        await Promise.all(formatted.map((art) => saveNewsDigest(authUser.uid, art)));
      }
      if (profile.notificationsEnabled) {
        sendStudyNotification(
          'Fresh BBC, CNN & Daily Star Brief Ready',
          `${formatted[0]?.headline || 'New IELTS writing sentences collected for Arif Hasan.'}`
        );
      }
      showToast(`Collected ${formatted.length} grounded news briefings.`);
    } finally {
      setCollectingNews(false);
    }
  }

  function handleSaveVocab(item: Omit<VocabItem, 'id' | 'createdAtMs'>) {
    const newItem: VocabItem = {
      ...item,
      id: makeId('vocab'),
      createdAtMs: Date.now(),
    };
    setVocab((prev) => [newItem, ...prev]);
    if (authUser) saveVocabItem(authUser.uid, newItem).catch(console.error);
    showToast(`Saved "${item.wordOrPhrase}" to Word Bank.`);
  }

  function handleToggleVocabMastery(item: VocabItem) {
    const nextLevel = item.masteryLevel === 'mastered' ? 'learning' : 'mastered';
    setVocab((prev) => prev.map((v) => (v.id === item.id ? { ...v, masteryLevel: nextLevel } : v)));
    if (authUser) toggleVocabMastery(authUser.uid, item.id, nextLevel).catch(console.error);
  }

  function handleDeleteVocab(id: string) {
    setVocab((prev) => prev.filter((v) => v.id !== id));
    if (authUser) deleteVocabItem(authUser.uid, id).catch(console.error);
  }

  function handleSaveAttempt(attempt: Omit<PracticeAttempt, 'id' | 'createdAtMs'>) {
    const full: PracticeAttempt = {
      ...attempt,
      id: makeId('att'),
      createdAtMs: Date.now(),
    };
    setAttempts((prev) => [full, ...prev]);
    if (authUser) savePracticeAttempt(authUser.uid, full).catch(console.error);
  }

  function handleDiscussNews(article: NewsArticleDigest) {
    const context = `${article.outlet}: "${article.headline}" — ${article.summaryEn}`;
    setActiveNewsContext(context);
    setActiveTab('tutor');
    handleSendMessage(
      `Let's discuss this ${article.outlet} story: "${article.headline}". Ask me a Band 7.5+ speaking or writing question about it.`
    ).catch(console.error);
  }

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: 'tutor', label: 'Tutor' },
    { id: 'skills', label: 'Skills' },
    { id: 'news', label: 'News Desk' },
    { id: 'vocab', label: 'Word Bank' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="text-xl font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Albion Studio
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-slate-900 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            type="button"
            onClick={handleSignInClick}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {authUser ? 'Synced · Sign Out' : 'Sync Google'}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
        {/* Mobile Tab Strip (Non-sticky to honor 15% mobile sticky cap) */}
        <div className="flex md:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {activeTab === 'today' && (
          <TodayBriefing
            profile={profile}
            tasks={tasks}
            vocabCount={vocab.length}
            checkInEn={checkInEn}
            checkInBn={checkInBn}
            wordOfTheDay={wordOfTheDay}
            generatingPlan={generatingPlan}
            onGeneratePlan={handleGenerateDailyPlan}
            onQuickTutorReply={handleSendMessage}
            onCompleteTask={handleCompleteTask}
            onUpdateProfile={handleUpdateProfile}
            onEnableNotifications={handleEnableNotifications}
            onSaveVocab={handleSaveVocab}
            onNavigate={(tab) => setActiveTab(tab)}
            onStartVoiceCall={() => setCallOpen(true)}
          />
        )}

        {activeTab === 'tutor' && (
          <TutorStudio
            messages={messages}
            languagePref={profile.languagePref}
            activeNewsContext={activeNewsContext}
            onClearNewsContext={() => setActiveNewsContext('')}
            onSendMessage={handleSendMessage}
            onSaveVocab={handleSaveVocab}
            onStartVoiceCall={() => setCallOpen(true)}
          />
        )}

        {activeTab === 'skills' && (
          <SkillsStudio
            targetBand={profile.targetBand}
            newsArticles={newsArticles}
            attempts={attempts}
            onSaveAttempt={handleSaveAttempt}
            onSaveVocab={handleSaveVocab}
          />
        )}

        {activeTab === 'news' && (
          <NewsDesk
            articles={newsArticles}
            collecting={collectingNews}
            onCollectNews={handleCollectNews}
            onDiscussWithCoach={handleDiscussNews}
            onSaveVocab={handleSaveVocab}
          />
        )}

        {activeTab === 'vocab' && (
          <WordBank
            items={vocab}
            onToggleMastery={handleToggleVocabMastery}
            onDelete={handleDeleteVocab}
          />
        )}
      </main>

      {/* Quiet Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-40 bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-lg shadow-lg border border-slate-700">
          {toastMsg}
        </div>
      )}

      <LiveCallModal
        open={callOpen}
        targetBand={profile.targetBand}
        languagePref={profile.languagePref}
        activeTopic={activeNewsContext}
        onClose={(summaryLines) => {
          setCallOpen(false);
          if (summaryLines && summaryLines.length > 0) {
            const summaryText = summaryLines
              .map((l) => `${l.speaker}: ${l.text}`)
              .join('\n')
              .slice(0, 5800);
            const callSummaryMsg: TutorMessage = {
              id: makeId('msg_call'),
              role: 'coach',
              text: `Voice Call Transcript:\n${summaryText}`,
              topicTag: 'Voice Call',
              createdAtMs: Date.now(),
            };
            setMessages((prev) => [...prev, callSummaryMsg]);
            if (authUser) saveMessage(authUser.uid, callSummaryMsg).catch(console.error);
            showToast('Voice call transcript saved to Tutor.');
          }
        }}
      />

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Albion IELTS Studio · Prepared for Arif Hasan</span>
          <span>British RP Coaching · English &amp; বাংলা</span>
        </div>
      </footer>
    </div>
  );
}
