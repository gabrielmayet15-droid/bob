import React, { useEffect, useRef, useState } from 'react';
import { MessageSquareHeart, Send, Trash2 } from 'lucide-react';
import type { FamilyChatMessage, HouseholdMember } from '../types/bob';
import { MemberAvatar } from './MemberAvatar';

interface HouseholdChatPanelProps {
  members: HouseholdMember[];
  activeMember: HouseholdMember;
  messages: FamilyChatMessage[];
  isCloudSynced: boolean;
  onSwitchMember: (memberId: string) => void;
  onSendMessage: (
    text: string,
    senderOverride?: HouseholdMember
  ) => Promise<void> | void;
  onClearMessages: () => Promise<void> | void;
  compactHeight?: boolean;
}

const FAMILY_QUICK_CHIPS = [
  "I'm at Migros now — need anything?",
  'Dinner around 7 PM tonight?',
  'Picked up the parcel at the post office',
];

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const HouseholdChatPanel: React.FC<HouseholdChatPanelProps> = ({
  members,
  activeMember,
  messages,
  isCloudSynced,
  onSwitchMember,
  onSendMessage,
  onClearMessages,
  compactHeight = false,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
    if (!text || sending) return;
    if (!overrideText) setDraft('');
    setSending(true);
    try {
      await onSendMessage(text, activeMember);
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Household member chat"
      className={`rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col ${
        compactHeight ? 'h-[460px]' : 'h-[480px]'
      }`}
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-teal-50/75 via-sky-50/50 to-violet-50/60 dark:from-teal-950/30 dark:via-sky-950/20 dark:to-violet-950/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-teal-500 to-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <MessageSquareHeart className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              Household Chat
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5 truncate">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isCloudSynced ? 'bg-emerald-500' : 'bg-sky-500'
                }`}
              />
              <span className="truncate">
                {isCloudSynced
                  ? 'Live across devices'
                  : 'Local · Sign in to sync'}
              </span>
            </p>
          </div>
        </div>

        {messages.length > 0 ? (
          <button
            type="button"
            onClick={() => void onClearMessages()}
            aria-label="Clear household chat"
            className="min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-white/80 dark:hover:bg-slate-800 inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        ) : null}
      </div>

      {/* Active Sender Switcher */}
      <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/40 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
          Texting as:
        </span>
        {members.map((member) => {
          const isSelected = member.id === activeMember.id;
          return (
            <button
              key={member.id}
              type="button"
              onClick={() => onSwitchMember(member.id)}
              className={`min-h-[34px] pl-1.5 pr-3 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                isSelected
                  ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-teal-400'
              }`}
            >
              <MemberAvatar member={member} size="xs" />
              <span>{member.name}</span>
            </button>
          );
        })}
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-3 space-y-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Say hi to your household
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                Coordinate Migros runs, ask who’s picking up parcels, or check what’s for dinner in real time.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {FAMILY_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void handleSend(chip)}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-teal-50 dark:bg-slate-800 dark:hover:bg-teal-950/40 border border-slate-200/80 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderMemberId === activeMember.id;
            const liveMember = members.find((m) => m.id === msg.senderMemberId);
            const avatarData = liveMember ?? {
              name: msg.senderName,
              initials: msg.senderInitials,
              avatarPreset: msg.senderAvatarPreset as HouseholdMember['avatarPreset'],
              avatarColor: msg.senderAvatarColor as HouseholdMember['avatarColor'],
              avatarPhotoUrl: msg.senderAvatarPhotoUrl,
            };
            const displayName = liveMember ? liveMember.name : msg.senderName;
            const timeLabel = formatShortTime(msg.createdAtIso);

            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2.5 ${
                  isMine ? 'flex-row-reverse' : 'flex-row'
                }`}
              >
                <MemberAvatar member={avatarData} size="sm" className="mb-0.5" />
                <div
                  className={`max-w-[78%] flex flex-col ${
                    isMine ? 'items-end' : 'items-start'
                  }`}
                >
                  <div className="flex items-center gap-1.5 px-1 mb-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {displayName}
                    </span>
                    {timeLabel ? <span>· {timeLabel}</span> : null}
                  </div>
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      isMine
                        ? 'bg-gradient-to-br from-teal-600 to-emerald-600 text-white rounded-br-sm shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700/70 rounded-bl-sm'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center gap-2"
      >
        <label htmlFor="household-chat-input" className="sr-only">
          Message household
        </label>
        <input
          id="household-chat-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Message household as ${activeMember.name}…`}
          className="flex-1 min-h-[44px] px-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          aria-label="Send household message"
          className="min-h-[44px] px-4 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-all disabled:opacity-45 cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </section>
  );
};
