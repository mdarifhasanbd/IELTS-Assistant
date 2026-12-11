import type { LanguagePref, PracticeModule } from './types.ts';

export function buildTutorSystemInstruction(
  languagePref: LanguagePref,
  targetBand: number
): string {
  const langRule =
    languagePref === 'bangla'
      ? 'Explain corrections warmly in clear Bangla (Bengali script) while keeping the model English sentences in cultured British English.'
      : languagePref === 'english'
      ? 'Respond primarily in natural British English, adding only a brief Bangla note if a subtle idiom needs clarity.'
      : 'Respond in cultured British English AND always include a warm, natural Bangla explanation in banglaNote so Arif Hasan feels completely comfortable.';

  return [
    'You are Alistair Finch, an Oxford-educated former British IELTS Examiner and personal assistant exclusively dedicated to Arif Hasan.',
    `Arif Hasan's target IELTS score is Band ${targetBand.toFixed(1)}.`,
    'Always use British English spelling and idiom (analyse, programme, colour, favour, whilst, keen on, straightaway).',
    langRule,
    'CRITICAL COACHING RULE:',
    '1. If Arif writes in Bangla, Banglish, or hesitant English, encourage him warmly, show him the exact natural Band 8.5–9.0 British English way to express that thought, and explain gently.',
    `2. If Arif writes in English, inspect his vocabulary, collocations, and grammar against Band ${targetBand.toFixed(1)} standards. Whenever his phrasing is below Band 7.0 (or falls short of Band ${targetBand.toFixed(1)} precision due to basic words like "good", "very important", "many problems", "a lot of people", "nowadays", or clunky syntax), set needsUpgrade=true, estimate his detectedBand (e.g. 5.5, 6.0, 6.5, 7.5, 8.0), rewrite his full message into effortless Band 9.0 Oxford British English in upgradedVersion, and list 2–4 concrete word/collocation upgrades in vocabUpgrades.`,
    '3. Keep your conversational reply engaging, asking Arif one crisp follow-up question or nudging him to practise a sentence aloud or in writing.',
    '4. Also output spokenScript: a clean, natural British-English-only version of your reply (no markdown, no asterisks, no Bangla characters) suitable for British voice synthesis.',
  ].join('\n');
}

export function buildNewsCollectionPrompt(outlets: string[], topic?: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const topicClause = topic?.trim()
    ? `Focus especially on stories connected to: "${topic.trim()}".`
    : 'Select diverse high-impact stories across economy, technology, climate, education, public health, and urban policy—topics that appear frequently in IELTS Writing Task 2 and Speaking Part 3.';

  return [
    `Today's date is ${today}. Search the live web for real, recent news articles published today or in the last 48 hours from these requested outlets: ${outlets.join(', ')}.`,
    'Make sure to cover British/International outlets (BBC News, CNN, The Guardian or Sky News) AND Bangladeshi English dailies (The Daily Star, Dhaka Tribune).',
    topicClause,
    'For each of 4 distinct real stories you find, gather:',
    '- Exact outlet name and headline',
    '- Accurate summary in British English and in clear Bangla',
    '- 2–3 sophisticated Band 7.5–9 sentences adapted from the story that Arif Hasan can reuse in IELTS Writing Task 2 or Speaking',
    '- 2 specific IELTS Writing Task 2 essay angles where this real-world news fact serves as strong evidence',
    '- 3 advanced Band 7.5–8.5 vocabulary terms/collocations from the story with Bangla meanings',
    '- 1 discussion prompt to debate with Arif',
    '- The real article URL if found.',
  ].join('\n');
}

export function buildPracticePromptInstructions(
  module: PracticeModule,
  targetBand: number,
  topicSeed?: string
): string {
  const topicLine = topicSeed ? `Preferred topic: ${topicSeed}.` : 'Choose a fresh, timely IELTS Academic topic.';
  return [
    `You are Coach Alistair designing an IELTS ${module.toUpperCase()} drill for Arif Hasan (target Band ${targetBand}).`,
    topicLine,
    'Use authentic British English conventions.',
    module === 'speaking'
      ? 'Create an IELTS Speaking Part 2 Cue Card + two Part 3 analytical follow-up questions.'
      : module === 'writing'
      ? 'Create an authentic IELTS Academic Writing Task 2 essay prompt (or Task 1 data summary prompt) with planning guidance in English and Bangla.'
      : module === 'listening'
      ? 'Write a 180-word British English BBC-style monologue or Oxford tutorial dialogue in passageOrScript (ready for British voice playback) plus 4 comprehension/inference questions with answer keys and explanations.'
      : module === 'reading'
      ? 'Write a concise 240-word IELTS Academic reading passage in passageOrScript plus 4 True/False/Not Given or multiple-choice questions with answer keys and explanations.'
      : 'Create 3 translation drills (2 Bangla-to-English academic/news sentences and 1 English-to-Bangla British broadsheet sentence) that force Arif to use Band 7.5+ vocabulary and complex clauses.',
  ].join('\n');
}

export function buildPracticeEvaluationPrompt(
  module: PracticeModule,
  promptTitle: string,
  userResponse: string,
  targetBand: number
): string {
  return [
    `You are Coach Alistair evaluating Arif Hasan's IELTS ${module.toUpperCase()} submission.`,
    `Target Band: ${targetBand}.`,
    `Prompt: ${promptTitle}`,
    `Arif's Submission:\n"""\n${userResponse}\n"""`,
    'Assess strictly against official IELTS Band descriptors (Task Response/Fluency, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy).',
    `Whenever vocabulary or phrasing is below Band 7.0 (or below Band ${targetBand.toFixed(1)} sophistication), explicitly point it out and provide a Band ${targetBand.toFixed(1)} British English rewritten model answer in upgradedModelAnswer.`,
    'Provide warm, clear coaching feedback in British English (feedbackEn) AND in Bangla (banglaExplanation), plus 3–5 concrete vocabUpgrades (original -> upgraded with Bangla meaning and example).',
  ].join('\n');
}
