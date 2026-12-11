import React, { useState } from 'react';
import { CheckCircle2, Search, Trash2, Volume2 } from 'lucide-react';
import type { VocabItem } from '../../shared/types.ts';
import { playBritishSpeech } from '../lib/audio.ts';

interface WordBankProps {
  items: VocabItem[];
  onToggleMastery: (item: VocabItem) => void;
  onDelete: (id: string) => void;
}

export const WordBank: React.FC<WordBankProps> = ({
  items,
  onToggleMastery,
  onDelete,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'learning' | 'mastered'>('all');

  const visible = items.filter((item) => {
    if (filter !== 'all' && item.masteryLevel !== filter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      item.wordOrPhrase.toLowerCase().includes(q) ||
      item.meaningEn.toLowerCase().includes(q) ||
      (item.meaningBn || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Arif’s Band 7.5+ Word Bank</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Upgraded vocabulary, British collocations, and news sentences saved for IELTS Speaking &amp; Writing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search words or Bangla..."
              className="pl-8 pr-3.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900 w-52"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'learning', 'mastered'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No saved expressions match this filter yet. Save vocabulary upgrades from Coach Alistair or News Desk.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visible.map((item) => (
            <div
              key={item.id}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500">
                      <span>{item.sourceOutlet || 'Coach Upgrade'}</span>
                      {item.upgradedFrom && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>
                            Replaces <span className="line-through">{item.upgradedFrom}</span>
                          </span>
                        </>
                      )}
                    </p>
                    <h2 className="text-base font-semibold text-slate-900 mt-1">
                      {item.wordOrPhrase}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => playBritishSpeech(`${item.wordOrPhrase}. ${item.exampleSentence}`)}
                    className="p-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 shrink-0 cursor-pointer"
                    title="Hear British pronunciation"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-xs text-slate-700">{item.meaningEn}</p>
                {item.meaningBn && <p className="text-xs text-slate-600">{item.meaningBn}</p>}
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                  “{item.exampleSentence}”
                </p>
                {item.ieltsEssayUse && (
                  <p className="text-xs text-slate-500">Essay Angle: {item.ieltsEssayUse}</p>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => onToggleMastery(item)}
                  className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer ${
                    item.masteryLevel === 'mastered' ? 'text-emerald-700' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{item.masteryLevel === 'mastered' ? 'Mastered' : 'Mark Mastered'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
