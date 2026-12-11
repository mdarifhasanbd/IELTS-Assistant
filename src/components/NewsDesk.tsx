import React, { useState } from 'react';
import {
  BookmarkPlus,
  ExternalLink,
  Loader2,
  MessageSquare,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import type { NewsArticleDigest, VocabItem } from '../../shared/types.ts';
import { playBritishSpeech } from '../lib/audio.ts';

interface NewsDeskProps {
  articles: NewsArticleDigest[];
  collecting: boolean;
  onCollectNews: (topic: string) => Promise<void>;
  onDiscussWithCoach: (article: NewsArticleDigest) => void;
  onSaveVocab: (item: Omit<VocabItem, 'id' | 'createdAtMs'>) => void;
}

const REGIONS = ['All Outlets', 'UK & BBC', 'Global / CNN', 'Bangladesh Daily'] as const;

export const NewsDesk: React.FC<NewsDeskProps> = ({
  articles,
  collecting,
  onCollectNews,
  onDiscussWithCoach,
  onSaveVocab,
}) => {
  const [regionFilter, setRegionFilter] = useState<(typeof REGIONS)[number]>('All Outlets');
  const [topicQuery, setTopicQuery] = useState('');
  const [savedSentences, setSavedSentences] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState('');

  const filtered =
    regionFilter === 'All Outlets'
      ? articles
      : articles.filter((a) => a.region === regionFilter);

  async function handleCollect(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    try {
      await onCollectNews(topicQuery);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to collect live news right now.');
    }
  }

  return (
    <div className="space-y-8">
      {/* Editorial News Banner */}
      <section className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900">
        <img
          src="/src/assets/images/news_desk_banner_1797003205622.jpg"
          alt="British broadsheets and study notebook"
          referrerPolicy="no-referrer"
          className="w-full h-56 md:h-64 object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/20 flex flex-col justify-end p-6 md:p-8">
          <p className="text-xs font-medium text-slate-300 mb-1">
            BBC News · CNN · UK Broadsheets · The Daily Star · Dhaka Tribune
          </p>
          <h1 className="text-2xl md:text-3xl font-display font-semibold text-white max-w-3xl">
            Live News Desk for IELTS Writing &amp; Speaking
          </h1>
          <p className="text-sm text-slate-200 mt-1.5 max-w-2xl">
            Collect today’s published stories, extract Band 7.5+ academic sentences, and debate them with Coach Alistair.
          </p>
        </div>
      </section>

      {/* Filter & Live Collection Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {REGIONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRegionFilter(r)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                regionFilter === r
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <form onSubmit={handleCollect} className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={topicQuery}
            onChange={(e) => setTopicQuery(e.target.value)}
            placeholder="Topic filter (e.g. economy, Dhaka, climate)"
            className="px-3.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 w-64"
          />
          <button
            type="submit"
            disabled={collecting}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {collecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>{collecting ? 'Gathering Live News...' : "Collect Today's News"}</span>
          </button>
        </form>
      </section>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {/* Articles Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-600">
            No news briefings in this view yet. Click “Collect Today’s News” to gather live articles from BBC, CNN, British channels, and Bangladeshi English dailies.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filtered.map((article) => (
            <article
              key={article.id}
              className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    <span className="font-medium text-slate-800">{article.outlet}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{article.region}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono">{article.dateKey}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => playBritishSpeech(`${article.headline}. ${article.summaryEn}`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-700 rounded-md hover:bg-slate-200 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Listen</span>
                  </button>
                </div>

                <h2 className="text-lg font-display font-semibold text-slate-900 leading-snug">
                  {article.headline}
                </h2>

                <p className="text-sm text-slate-700 leading-relaxed">{article.summaryEn}</p>
                {article.summaryBn && (
                  <p className="text-xs text-slate-500 leading-relaxed border-b border-slate-100 pb-4">
                    {article.summaryBn}
                  </p>
                )}

                {/* Reusable Band 7.5+ Sentences */}
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-600">
                    Band 7.5+ Sentences for Writing &amp; Speaking
                  </p>
                  {article.keySentences.map((sentence, idx) => {
                    const key = `${article.id}-${idx}`;
                    return (
                      <div
                        key={key}
                        className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-start justify-between gap-3"
                      >
                        <p className="text-xs text-slate-800 leading-relaxed">“{sentence}”</p>
                        <button
                          type="button"
                          disabled={savedSentences[key]}
                          onClick={() => {
                            onSaveVocab({
                              wordOrPhrase: sentence.slice(0, 180),
                              meaningEn: `Writing Task 2 evidence from ${article.outlet}`,
                              meaningBn: article.summaryBn.slice(0, 220),
                              exampleSentence: sentence,
                              sourceOutlet: article.outlet,
                              ieltsEssayUse: article.writingEssayAngles[0] || '',
                              masteryLevel: 'learning',
                            });
                            setSavedSentences((prev) => ({ ...prev, [key]: true }));
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <BookmarkPlus className="w-3 h-3" />
                          <span>{savedSentences[key] ? 'Saved' : 'Save'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Writing Task 2 Essay Angles */}
                {article.writingEssayAngles.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-slate-600">IELTS Writing Task 2 Essay Angles</p>
                    <ul className="space-y-1 text-xs text-slate-600 list-disc pl-5">
                      {article.writingEssayAngles.map((angle, i) => (
                        <li key={i}>{angle}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Key Vocabulary */}
                {article.vocabHighlights && article.vocabHighlights.length > 0 && (
                  <div className="flex flex-wrap gap-3 pt-1 text-xs text-slate-600">
                    {article.vocabHighlights.map((v, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() =>
                          onSaveVocab({
                            wordOrPhrase: v.term,
                            meaningEn: `${v.bandLevel} expression from ${article.outlet}`,
                            meaningBn: v.meaningBn,
                            exampleSentence: article.keySentences[0] || article.summaryEn,
                            sourceOutlet: article.outlet,
                            masteryLevel: 'learning',
                          })
                        }
                        className="underline decoration-slate-300 hover:decoration-slate-900 hover:text-slate-900 cursor-pointer"
                        title="Click to save to Word Bank"
                      >
                        {v.term} ({v.meaningBn})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                {article.sourceUrl ? (
                  <a
                    href={article.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    <span>Read Original</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <span className="text-xs text-slate-400">Grounded summary</span>
                )}

                <button
                  type="button"
                  onClick={() => onDiscussWithCoach(article)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Discuss with Alistair</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
