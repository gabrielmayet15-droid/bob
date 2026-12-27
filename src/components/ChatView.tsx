import React, { useEffect, useRef, useState } from 'react';
import {
  ChefHat,
  ListChecks,
  Loader2,
  MapPin,
  MessageSquareHeart,
  Package,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  ChatMessage,
  ErrandItem,
  FamilyChatMessage,
  HouseholdMember,
  PantryItem,
} from '../types/bob';
import { askBobChatWithGemini } from '../services/bobAi';
import { BobMark } from './BobMark';
import { HouseholdChatPanel } from './HouseholdChatPanel';

interface ChatViewProps {
  messages: ChatMessage[];
  pantry: PantryItem[];
  errands: ErrandItem[];
  members: HouseholdMember[];
  activeMember: HouseholdMember;
  familyMessages: FamilyChatMessage[];
  isCloudSynced: boolean;
  onAddMessages: (newMsgs: ChatMessage[]) => Promise<void> | void;
  onClearMessages: () => Promise<void> | void;
  onSwitchMember: (memberId: string) => void;
  onSendFamilyMessage: (
    text: string,
    senderOverride?: HouseholdMember
  ) => Promise<void> | void;
  onClearFamilyMessages: () => Promise<void> | void;
}

const STARTER_PROMPTS = [
  {
    label: 'What can I cook tonight from my expiring pantry items?',
    icon: ChefHat,
    accent: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    label: 'Which groceries or errands should I pick up on my next trip?',
    icon: ListChecks,
    accent: 'text-sky-600 dark:text-sky-400',
  },
  {
    label: 'What is running low or expiring soon in my pantry?',
    icon: Package,
    accent: 'text-amber-600 dark:text-amber-400',
  },
  {
    label: 'How can I plan a quick Migros or Coop run from my list?',
    icon: MapPin,
    accent: 'text-violet-600 dark:text-violet-400',
  },
];

function renderSafeFormattedLines(text: string): React.ReactNode {
  const blocks = text.split(/\n{2,}/);
  return blocks.map((block, bIdx) => {
    const lines = block.split('\n');
    const isBulletList = lines.every(
      (l) => l.trim().startsWith('- ') || l.trim().startsWith('• ') || /^\d+\.\s/.test(l.trim())
    );
    if (isBulletList) {
      return (
        <ul key={bIdx} className="space-y-1.5 pl-4 list-disc">
          {lines.map((line, lIdx) => (
            <li key={lIdx} className="leading-relaxed">
              {line.trim().replace(/^(- |• |\d+\.\s)/, '')}
            </li>
          ))}
        </ul>
      );
    }
    return (
      <p key={bIdx} className="leading-relaxed whitespace-pre-wrap">
        {block}
      </p>
    );
  });
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  pantry,
  errands,
  members,
  activeMember,
  familyMessages,
  isCloudSynced,
  onAddMessages,
  onClearMessages,
  onSwitchMember,
  onSendFamilyMessage,
  onClearFamilyMessages,
}) => {
  const [channel, setChannel] = useState<'bob' | 'household'>('bob');
  const [input, setInput] = useState('');
  const [includeHousehold, setIncludeHousehold] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleStopThinking = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsSending(false);
  };

  const sendQuestion = async (overrideText?: string) => {
    const query = (overrideText ?? input).trim();
    if (!query || isSending) return;

    const nowIso = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      text: query,
      createdAtIso: nowIso,
    };

    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (!overrideText) setInput('');
    setError(null);
    setIsSending(true);

    try {
      await onAddMessages([userMsg]);
      if (controller.signal.aborted) return;

      const historyForAi = [...messages, userMsg].map((m) => ({
        role: m.role,
        text: m.text,
      }));
      const reply = await askBobChatWithGemini({
        messages: historyForAi,
        pantry,
        errands,
        includeHouseholdContext: includeHousehold,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      const assistantMsg: ChatMessage = {
        id: `msg_a_${Date.now() + 1}`,
        role: 'assistant',
        text: reply,
        createdAtIso: new Date().toISOString(),
      };
      await onAddMessages([assistantMsg]);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Bob could not respond.');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Channel Toggle: Ask Bob AI vs Household Chat */}
      <div className="inline-flex rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-1 shadow-xs">
        <button
          type="button"
          onClick={() => setChannel('bob')}
          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
            channel === 'bob'
              ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Ask Bob AI</span>
        </button>
        <button
          type="button"
          onClick={() => setChannel('household')}
          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
            channel === 'household'
              ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <MessageSquareHeart className="w-3.5 h-3.5" />
          <span>Household Chat</span>
          {familyMessages.length > 0 ? (
            <span className="ml-0.5 text-[11px] opacity-85 tabular-nums">
              ({familyMessages.length})
            </span>
          ) : null}
        </button>
      </div>

      {channel === 'household' ? (
        <HouseholdChatPanel
          members={members}
          activeMember={activeMember}
          messages={familyMessages}
          isCloudSynced={isCloudSynced}
          onSwitchMember={onSwitchMember}
          onSendMessage={onSendFamilyMessage}
          onClearMessages={onClearFamilyMessages}
        />
      ) : (
        <div className="flex flex-col h-[calc(100vh-17.5rem)] md:h-[calc(100vh-15rem)] min-h-[440px] rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
          {/* Top Chat Header */}
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-violet-50/70 via-sky-50/50 to-emerald-50/60 dark:from-violet-950/30 dark:via-sky-950/20 dark:to-emerald-950/20 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <BobMark size={34} />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Ask Bob Anything
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Science, history, coding, travel, cooking, or your pantry
                  {isCloudSynced ? ' · Synced across devices' : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none min-h-[36px] px-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700">
                <input
                  type="checkbox"
                  checked={includeHousehold}
                  onChange={(e) => setIncludeHousehold(e.target.checked)}
                  className="rounded accent-violet-600"
                />
                <span>Pantry-aware</span>
              </label>
              {messages.length > 0 ? (
                <button
                  type="button"
                  onClick={() => void onClearMessages()}
                  aria-label="Clear chat history"
                  className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl text-xs font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-white/80 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Clear</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Message Stream */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {messages.length === 0 ? (
              <div className="max-w-2xl mx-auto py-4 space-y-5">
                <div className="text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-500 via-sky-500 to-emerald-500 text-white mx-auto flex items-center justify-center shadow-sm">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Every question, one calm chat
                  </h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Ask about recipes from your fridge, expiring pantry items, upcoming errands, or your next grocery trip.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {STARTER_PROMPTS.map((prompt) => {
                    const Icon = prompt.icon;
                    return (
                      <button
                        key={prompt.label}
                        type="button"
                        onClick={() => void sendQuestion(prompt.label)}
                        className="p-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-900/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 text-left flex items-start gap-2.5 transition-colors cursor-pointer"
                      >
                        <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${prompt.accent}`} />
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-snug">
                          {prompt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-3 ${
                      isUser ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {!isUser ? <BobMark size={30} className="shrink-0 mt-1" /> : null}
                    <div
                      className={`max-w-[85%] sm:max-w-[76%] rounded-2xl px-4 py-3 text-sm space-y-2 ${
                        isUser
                          ? 'bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xs'
                          : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 border border-slate-200/60 dark:border-slate-700/60'
                      }`}
                    >
                      {renderSafeFormattedLines(msg.text)}
                    </div>
                  </div>
                );
              })
            )}

            {isSending ? (
              <div className="flex items-center gap-3">
                <BobMark size={30} className="shrink-0" />
                <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 px-4 py-3 text-sm text-slate-600 dark:text-slate-300 inline-flex items-center gap-3">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-violet-600 dark:text-violet-400" />
                    <span>Bob is thinking…</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleStopThinking}
                    aria-label="Stop Bob from thinking"
                    className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Stop</span>
                  </button>
                </div>
              </div>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-300"
              >
                {error}
              </div>
            ) : null}
            <div ref={endRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion();
            }}
            className="p-3 sm:p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 flex items-center gap-2.5"
          >
            <label htmlFor="ask-bob-input" className="sr-only">
              Ask Bob any question
            </label>
            <input
              id="ask-bob-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Bob any question..."
              className="flex-1 min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            {isSending ? (
              <button
                type="button"
                onClick={handleStopThinking}
                aria-label="Stop Bob from thinking"
                className="min-h-[46px] px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send message to Bob"
                className="min-h-[46px] px-4 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all disabled:opacity-45 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Ask</span>
              </button>
            )}
          </form>
        </div>
      )}
    </div>
  );
};
