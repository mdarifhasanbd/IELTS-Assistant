import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  DailyTask,
  NewsArticleDigest,
  PracticeAttempt,
  TutorMessage,
  UserProfile,
  VocabItem,
} from '../../shared/types.ts';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;
export type OperationType = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

function clamp(value: string | undefined, max: number): string {
  return (value ?? '').slice(0, max);
}

function toMs(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

export async function ensureUserProfile(uid: string, fallbackName = 'Arif Hasan'): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      let targetBand = Number(data.targetBand || 9.0);
      if (targetBand === 7.5 && typeof window !== 'undefined' && localStorage.getItem('albion_band9_migrated_v2') !== '1') {
        targetBand = 9.0;
        localStorage.setItem('albion_band9_migrated_v2', '1');
        updateDoc(ref, { targetBand: 9.0, updatedAt: serverTimestamp() }).catch(console.error);
      }
      return {
        displayName: String(data.displayName || fallbackName),
        targetBand,
        languagePref: (data.languagePref as UserProfile['languagePref']) || 'bilingual',
        reminderHour: Number(data.reminderHour ?? 9),
        notificationsEnabled: Boolean(data.notificationsEnabled),
        streakCount: Number(data.streakCount ?? 1),
        lastCheckInDate: String(data.lastCheckInDate || new Date().toISOString().slice(0, 10)),
      };
    }

    const today = new Date().toISOString().slice(0, 10);
    const initial: UserProfile = {
      displayName: clamp(fallbackName || 'Arif Hasan', 100) || 'Arif Hasan',
      targetBand: 9.0,
      languagePref: 'bilingual',
      reminderHour: 9,
      notificationsEnabled: false,
      streakCount: 1,
      lastCheckInDate: today,
    };

    await setDoc(ref, {
      ownerId: uid,
      ...initial,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return initial;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(uid: string, patch: Partial<UserProfile>): Promise<void> {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.displayName !== undefined) payload.displayName = clamp(patch.displayName, 100) || 'Arif Hasan';
    if (patch.targetBand !== undefined) payload.targetBand = Math.min(9, Math.max(5, Number(patch.targetBand)));
    if (patch.languagePref !== undefined) payload.languagePref = patch.languagePref;
    if (patch.reminderHour !== undefined) payload.reminderHour = Math.min(23, Math.max(0, Math.round(patch.reminderHour)));
    if (patch.notificationsEnabled !== undefined) payload.notificationsEnabled = Boolean(patch.notificationsEnabled);
    if (patch.streakCount !== undefined) payload.streakCount = Math.max(0, Math.round(patch.streakCount));
    if (patch.lastCheckInDate !== undefined) payload.lastCheckInDate = clamp(patch.lastCheckInDate, 32);
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadDailyTasks(uid: string): Promise<DailyTask[]> {
  const path = `users/${uid}/dailyTasks`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(24)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        dateKey: String(data.dateKey),
        module: data.module,
        title: String(data.title),
        prompt: String(data.prompt),
        banglaHint: data.banglaHint ? String(data.banglaHint) : undefined,
        targetBand: Number(data.targetBand || 7.5),
        status: data.status === 'completed' ? 'completed' : 'pending',
        userSubmission: data.userSubmission ? String(data.userSubmission) : undefined,
        coachFeedback: data.coachFeedback ? String(data.coachFeedback) : undefined,
        estimatedBand: data.estimatedBand !== undefined ? Number(data.estimatedBand) : undefined,
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveDailyTask(uid: string, task: DailyTask): Promise<void> {
  const path = `users/${uid}/dailyTasks/${task.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      dateKey: clamp(task.dateKey, 20),
      module: task.module,
      title: clamp(task.title, 200),
      prompt: clamp(task.prompt, 2500),
      targetBand: Math.min(9, Math.max(5, Number(task.targetBand || 7.5))),
      status: task.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (task.banglaHint) payload.banglaHint = clamp(task.banglaHint, 1500);
    await setDoc(doc(db, 'users', uid, 'dailyTasks', task.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function completeDailyTask(
  uid: string,
  taskId: string,
  userSubmission: string,
  coachFeedback: string,
  estimatedBand: number
): Promise<void> {
  const path = `users/${uid}/dailyTasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'dailyTasks', taskId), {
      status: 'completed',
      userSubmission: clamp(userSubmission, 6000),
      coachFeedback: clamp(coachFeedback, 6000),
      estimatedBand: Math.min(9, Math.max(1, Number(estimatedBand))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadMessages(uid: string): Promise<TutorMessage[]> {
  const path = `users/${uid}/messages`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const upgrades = Array.isArray(data.vocabUpgrades)
          ? (data.vocabUpgrades as string[]).map((line) => {
              const [original = '', upgraded = '', meaningBn = '', example = ''] = line.split(' || ');
              return { original, upgraded, meaningBn, example };
            })
          : undefined;
        return {
          id: d.id,
          role: data.role === 'user' ? 'user' : 'coach',
          text: String(data.text),
          banglaNote: data.banglaNote ? String(data.banglaNote) : undefined,
          detectedBand: data.detectedBand !== undefined ? Number(data.detectedBand) : undefined,
          upgradedVersion: data.upgradedVersion ? String(data.upgradedVersion) : undefined,
          vocabUpgrades: upgrades,
          correctionReason: data.correctionReason ? String(data.correctionReason) : undefined,
          topicTag: data.topicTag ? String(data.topicTag) : undefined,
          createdAtMs: toMs(data.createdAt),
        } as TutorMessage;
      })
      .reverse();
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveMessage(uid: string, msg: TutorMessage): Promise<void> {
  const path = `users/${uid}/messages/${msg.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      role: msg.role,
      text: clamp(msg.text, 6000) || '...',
      createdAt: serverTimestamp(),
    };
    if (msg.banglaNote) payload.banglaNote = clamp(msg.banglaNote, 3000);
    if (msg.detectedBand !== undefined) payload.detectedBand = Math.min(9, Math.max(1, Number(msg.detectedBand)));
    if (msg.upgradedVersion) payload.upgradedVersion = clamp(msg.upgradedVersion, 3000);
    if (msg.correctionReason) payload.correctionReason = clamp(msg.correctionReason, 2000);
    if (msg.topicTag) payload.topicTag = clamp(msg.topicTag, 80);
    if (msg.vocabUpgrades && msg.vocabUpgrades.length > 0) {
      payload.vocabUpgrades = msg.vocabUpgrades
        .slice(0, 8)
        .map((u) => clamp(`${u.original} || ${u.upgraded} || ${u.meaningBn} || ${u.example}`, 200));
    }
    await setDoc(doc(db, 'users', uid, 'messages', msg.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadVocabBank(uid: string): Promise<VocabItem[]> {
  const path = `users/${uid}/vocabBank`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        wordOrPhrase: String(data.wordOrPhrase),
        upgradedFrom: data.upgradedFrom ? String(data.upgradedFrom) : undefined,
        meaningEn: String(data.meaningEn),
        meaningBn: data.meaningBn ? String(data.meaningBn) : undefined,
        exampleSentence: String(data.exampleSentence),
        sourceOutlet: data.sourceOutlet ? String(data.sourceOutlet) : undefined,
        ieltsEssayUse: data.ieltsEssayUse ? String(data.ieltsEssayUse) : undefined,
        masteryLevel: data.masteryLevel === 'mastered' ? 'mastered' : 'learning',
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveVocabItem(uid: string, item: VocabItem): Promise<void> {
  const path = `users/${uid}/vocabBank/${item.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      wordOrPhrase: clamp(item.wordOrPhrase, 200),
      meaningEn: clamp(item.meaningEn, 500) || 'Advanced academic expression',
      exampleSentence: clamp(item.exampleSentence, 1000) || item.wordOrPhrase,
      masteryLevel: item.masteryLevel,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (item.upgradedFrom) payload.upgradedFrom = clamp(item.upgradedFrom, 200);
    if (item.meaningBn) payload.meaningBn = clamp(item.meaningBn, 500);
    if (item.sourceOutlet) payload.sourceOutlet = clamp(item.sourceOutlet, 120);
    if (item.ieltsEssayUse) payload.ieltsEssayUse = clamp(item.ieltsEssayUse, 600);
    await setDoc(doc(db, 'users', uid, 'vocabBank', item.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleVocabMastery(
  uid: string,
  vocabId: string,
  masteryLevel: 'learning' | 'mastered'
): Promise<void> {
  const path = `users/${uid}/vocabBank/${vocabId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'vocabBank', vocabId), {
      masteryLevel,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVocabItem(uid: string, vocabId: string): Promise<void> {
  const path = `users/${uid}/vocabBank/${vocabId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'vocabBank', vocabId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadPracticeAttempts(uid: string): Promise<PracticeAttempt[]> {
  const path = `users/${uid}/practiceAttempts`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        module: data.module,
        promptTitle: String(data.promptTitle),
        userResponse: String(data.userResponse),
        bandScore: Number(data.bandScore || 6.5),
        lexicalFeedback: String(data.lexicalFeedback),
        upgradedModelAnswer: String(data.upgradedModelAnswer),
        banglaExplanation: data.banglaExplanation ? String(data.banglaExplanation) : undefined,
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePracticeAttempt(uid: string, attempt: PracticeAttempt): Promise<void> {
  const path = `users/${uid}/practiceAttempts/${attempt.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      module: attempt.module,
      promptTitle: clamp(attempt.promptTitle, 300),
      userResponse: clamp(attempt.userResponse, 8000),
      bandScore: Math.min(9, Math.max(1, Number(attempt.bandScore))),
      lexicalFeedback: clamp(attempt.lexicalFeedback, 4000),
      upgradedModelAnswer: clamp(attempt.upgradedModelAnswer, 6000),
      createdAt: serverTimestamp(),
    };
    if (attempt.banglaExplanation) payload.banglaExplanation = clamp(attempt.banglaExplanation, 3000);
    await setDoc(doc(db, 'users', uid, 'practiceAttempts', attempt.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadNewsDigests(uid: string): Promise<NewsArticleDigest[]> {
  const path = `users/${uid}/newsDigests`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(16)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const outlet = String(data.outlet || 'BBC News');
      const region: NewsArticleDigest['region'] = outlet.toLowerCase().includes('star') ||
        outlet.toLowerCase().includes('tribune') ||
        outlet.toLowerCase().includes('new age')
        ? 'Bangladesh Daily'
        : outlet.toLowerCase().includes('cnn')
        ? 'Global / CNN'
        : 'UK & BBC';
      return {
        id: d.id,
        dateKey: String(data.dateKey),
        outlet,
        region,
        headline: String(data.headline),
        summaryEn: String(data.summaryEn),
        summaryBn: data.summaryBn ? String(data.summaryBn) : '',
        keySentences: Array.isArray(data.keySentences) ? (data.keySentences as string[]) : [],
        writingEssayAngles: Array.isArray(data.writingEssayAngles)
          ? (data.writingEssayAngles as string[])
          : [],
        discussionPrompt: 'How could you apply this news example to an IELTS Writing Task 2 essay?',
        vocabHighlights: [],
        sourceUrl: data.sourceUrl ? String(data.sourceUrl) : undefined,
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveNewsDigest(uid: string, article: NewsArticleDigest): Promise<void> {
  const path = `users/${uid}/newsDigests/${article.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      dateKey: clamp(article.dateKey, 20),
      outlet: clamp(article.outlet, 120),
      headline: clamp(article.headline, 300),
      summaryEn: clamp(article.summaryEn, 2500),
      keySentences: article.keySentences.slice(0, 6).map((s) => clamp(s, 500)),
      writingEssayAngles: article.writingEssayAngles.slice(0, 4).map((a) => clamp(a, 500)),
      createdAt: serverTimestamp(),
    };
    if (article.summaryBn) payload.summaryBn = clamp(article.summaryBn, 2500);
    if (article.sourceUrl) payload.sourceUrl = clamp(article.sourceUrl, 600);
    await setDoc(doc(db, 'users', uid, 'newsDigests', article.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// --- Local Browser Storage (Instant Offline / Guest Studio Backup) ---
const LOCAL_STORAGE_KEY = 'albion_ielts_arif_studio_v2';

export interface LocalStudioState {
  profile: UserProfile;
  tasks: DailyTask[];
  messages: TutorMessage[];
  vocab: VocabItem[];
  attempts: PracticeAttempt[];
  news: NewsArticleDigest[];
}

export function loadLocalStudio(): LocalStudioState | null {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LocalStudioState;
  } catch {
    return null;
  }
}

export function saveLocalStudio(state: LocalStudioState): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors on local cache
  }
}
