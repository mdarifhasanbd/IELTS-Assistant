export type LanguagePref = 'bilingual' | 'english' | 'bangla';
export type PracticeModule = 'speaking' | 'writing' | 'listening' | 'reading' | 'translation';
export type TaskModule = PracticeModule | 'news';

export interface VocabUpgrade {
  original: string;
  upgraded: string;
  meaningBn: string;
  example: string;
}

export interface TutorMessage {
  id: string;
  role: 'coach' | 'user';
  text: string;
  banglaNote?: string;
  detectedBand?: number;
  upgradedVersion?: string;
  vocabUpgrades?: VocabUpgrade[];
  correctionReason?: string;
  topicTag?: string;
  createdAtMs: number;
}

export interface DailyTask {
  id: string;
  dateKey: string;
  module: TaskModule;
  title: string;
  prompt: string;
  banglaHint?: string;
  targetBand: number;
  status: 'pending' | 'completed';
  userSubmission?: string;
  coachFeedback?: string;
  estimatedBand?: number;
  createdAtMs: number;
}

export interface VocabItem {
  id: string;
  wordOrPhrase: string;
  upgradedFrom?: string;
  meaningEn: string;
  meaningBn?: string;
  exampleSentence: string;
  sourceOutlet?: string;
  ieltsEssayUse?: string;
  masteryLevel: 'learning' | 'mastered';
  createdAtMs: number;
}

export interface NewsArticleDigest {
  id: string;
  dateKey: string;
  outlet: string;
  region: 'UK & BBC' | 'Global / CNN' | 'Bangladesh Daily';
  headline: string;
  summaryEn: string;
  summaryBn: string;
  keySentences: string[];
  writingEssayAngles: string[];
  discussionPrompt: string;
  vocabHighlights: {
    term: string;
    meaningBn: string;
    bandLevel: string;
  }[];
  sourceUrl?: string;
  createdAtMs: number;
}

export interface PracticeQuestion {
  id: string;
  question: string;
  options?: string[];
  answerKey: string;
  explanationEn: string;
  explanationBn: string;
}

export interface GeneratedPracticePrompt {
  module: PracticeModule;
  title: string;
  instructionsEn: string;
  instructionsBn: string;
  passageOrScript?: string;
  cueCardBullets?: string[];
  questions?: PracticeQuestion[];
  translationItems?: {
    id: string;
    direction: 'bn-to-en' | 'en-to-bn';
    sourceText: string;
    contextNote: string;
  }[];
  targetBand: number;
}

export interface PracticeEvaluation {
  bandScore: number;
  lexicalScore: number;
  grammarScore: number;
  coherenceScore: number;
  taskScore: number;
  feedbackEn: string;
  banglaExplanation: string;
  upgradedModelAnswer: string;
  vocabUpgrades: VocabUpgrade[];
}

export interface PracticeAttempt {
  id: string;
  module: PracticeModule;
  promptTitle: string;
  userResponse: string;
  bandScore: number;
  lexicalFeedback: string;
  upgradedModelAnswer: string;
  banglaExplanation?: string;
  createdAtMs: number;
}

export interface UserProfile {
  displayName: string;
  targetBand: number;
  languagePref: LanguagePref;
  reminderHour: number;
  notificationsEnabled: boolean;
  streakCount: number;
  lastCheckInDate: string;
}
