import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Camera,
  Check,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AvatarColorId,
  AvatarPresetId,
  ErrandItem,
  FamilyChatMessage,
  HouseholdMember,
  PantryItem,
} from '../types/bob';
import { getExpiryInfo } from '../utils/pantryLogic';
import {
  hashMemberPassword,
  validateMemberPassword,
  verifyMemberPassword,
} from '../utils/memberSecurity';
import {
  formatFirebaseAuthError,
  resendVerificationEmail,
  signInWithEmail,
  signInWithGooglePopup,
  signOutAccount,
  signUpWithEmail,
} from '../services/firestoreSync';
import {
  AVATAR_COLORS,
  AVATAR_PRESETS,
  MemberAvatar,
  compressAvatarImageFile,
  computeInitials,
  renderPresetGlyph,
} from './MemberAvatar';
import { HouseholdChatPanel } from './HouseholdChatPanel';

interface HouseholdViewProps {
  members: HouseholdMember[];
  activeMemberId: string;
  errands: ErrandItem[];
  pantry: PantryItem[];
  familyMessages: FamilyChatMessage[];
  authUser: User | null;
  authReady: boolean;
  isCloudSynced: boolean;
  onSwitchMember: (memberId: string) => void;
  onSaveMember: (member: HouseholdMember, isNew: boolean) => Promise<void> | void;
  onDeleteMember: (memberId: string) => Promise<void> | void;
  onSendFamilyMessage: (
    text: string,
    senderOverride?: HouseholdMember
  ) => Promise<void> | void;
  onClearFamilyMessages: () => Promise<void> | void;
  onResetDemo: () => void;
  onRefreshAuthUser: () => Promise<void>;
}

const ROLE_PRESETS = ['You', 'Partner', 'Roommate', 'Family', 'Guest'];

export const HouseholdView: React.FC<HouseholdViewProps> = ({
  members,
  activeMemberId,
  errands,
  pantry,
  familyMessages,
  authUser,
  authReady,
  isCloudSynced,
  onSwitchMember,
  onSaveMember,
  onDeleteMember,
  onSendFamilyMessage,
  onClearFamilyMessages,
  onResetDemo,
  onRefreshAuthUser,
}) => {
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Member password lock & setup modal state
  const [unlockTarget, setUnlockTarget] = useState<HouseholdMember | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockShowPw, setUnlockShowPw] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [setupTarget, setSetupTarget] = useState<HouseholdMember | null>(null);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupShowPw, setSetupShowPw] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  // Member & Avatar Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState('Household');
  const [avatarColor, setAvatarColor] = useState<AvatarColorId>('emerald');
  const [avatarPreset, setAvatarPreset] = useState<AvatarPresetId>('smile');
  const [avatarPhotoUrl, setAvatarPhotoUrl] = useState<string>('');
  const [editorPassword, setEditorPassword] = useState('');
  const [editorPasswordConfirm, setEditorPasswordConfirm] = useState('');
  const [editorShowPw, setEditorShowPw] = useState(false);
  const [editorSaveBusy, setEditorSaveBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeMember =
    members.find((m) => m.id === activeMemberId) ?? members[0];

  const nowMs = Date.now();
  const openErrands = errands.filter((e) => !e.checked);
  const urgentPantryCount = pantry.filter(
    (p) => getExpiryInfo(p, nowMs).daysLeft <= 2
  ).length;

  const openEditorDirectly = (member: HouseholdMember) => {
    setEditingMemberId(member.id);
    setMemberName(member.name);
    setMemberRole(member.roleLabel);
    setAvatarColor(member.avatarColor || 'sky');
    setAvatarPreset(member.avatarPreset || 'initials');
    setAvatarPhotoUrl(member.avatarPhotoUrl || '');
    setEditorPassword('');
    setEditorPasswordConfirm('');
    setEditorShowPw(false);
    setEditorError(null);
    setEditorOpen(true);
  };

  const handleRequestEditMember = (member: HouseholdMember) => {
    if (member.passwordHash && member.passwordSalt) {
      setUnlockTarget(member);
      setUnlockPassword('');
      setUnlockShowPw(false);
      setUnlockError(null);
    } else {
      setSetupTarget(member);
      setSetupPassword('');
      setSetupConfirm('');
      setSetupShowPw(false);
      setSetupError(null);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockTarget) return;
    if (!unlockPassword) {
      setUnlockError('Please enter your profile password.');
      return;
    }
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      const ok = await verifyMemberPassword(
        unlockPassword,
        unlockTarget.passwordSalt,
        unlockTarget.passwordHash
      );
      if (!ok) {
        setUnlockError(`Incorrect password for ${unlockTarget.name}.`);
        return;
      }
      const unlocked = unlockTarget;
      setUnlockTarget(null);
      setUnlockPassword('');
      openEditorDirectly(unlocked);
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleSetupPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupTarget) return;
    const validation = validateMemberPassword(setupPassword, setupConfirm);
    if (!validation.ok) {
      setSetupError(validation.error || 'Invalid password.');
      return;
    }
    setSetupBusy(true);
    setSetupError(null);
    try {
      const digest = await hashMemberPassword(setupPassword);
      const updatedMember: HouseholdMember = {
        ...setupTarget,
        passwordSalt: digest.salt,
        passwordHash: digest.hash,
      };
      await onSaveMember(updatedMember, false);
      setSetupTarget(null);
      setSetupPassword('');
      setSetupConfirm('');
      openEditorDirectly(updatedMember);
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'Could not set profile password.'
      );
    } finally {
      setSetupBusy(false);
    }
  };

  const openAddMember = () => {
    const nextColor =
      AVATAR_COLORS[members.length % AVATAR_COLORS.length]?.id || 'emerald';
    const nextPreset =
      AVATAR_PRESETS[(members.length + 2) % AVATAR_PRESETS.length]?.id || 'smile';
    setEditingMemberId(null);
    setMemberName('');
    setMemberRole('Roommate');
    setAvatarColor(nextColor);
    setAvatarPreset(nextPreset);
    setAvatarPhotoUrl('');
    setEditorPassword('');
    setEditorPasswordConfirm('');
    setEditorShowPw(false);
    setEditorError(null);
    setEditorOpen(true);
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setEditorError(null);
    try {
      const dataUrl = await compressAvatarImageFile(file);
      setAvatarPhotoUrl(dataUrl);
    } catch (err) {
      setEditorError(
        err instanceof Error ? err.message : 'Could not load that image.'
      );
    } finally {
      setPhotoBusy(false);
      e.target.value = '';
    }
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = memberName.trim();
    if (!trimmedName) {
      setEditorError('Please enter a name.');
      return;
    }

    const isNew = editingMemberId === null;
    const existing = !isNew
      ? members.find((m) => m.id === editingMemberId)
      : undefined;

    let passwordSalt = existing?.passwordSalt;
    let passwordHash = existing?.passwordHash;

    if (isNew || editorPassword.length > 0 || editorPasswordConfirm.length > 0) {
      const pwCheck = validateMemberPassword(editorPassword, editorPasswordConfirm);
      if (!pwCheck.ok) {
        setEditorError(pwCheck.error || 'Please invent a valid password.');
        return;
      }
      setEditorSaveBusy(true);
      try {
        const digest = await hashMemberPassword(editorPassword);
        passwordSalt = digest.salt;
        passwordHash = digest.hash;
      } catch (err) {
        setEditorSaveBusy(false);
        setEditorError(
          err instanceof Error ? err.message : 'Could not secure password.'
        );
        return;
      }
    } else {
      setEditorSaveBusy(true);
    }

    try {
      const payload: HouseholdMember = {
        id: existing ? existing.id : `mem_${Date.now()}`,
        name: trimmedName,
        roleLabel: memberRole.trim() || 'Household',
        initials: computeInitials(trimmedName),
        avatarColor,
        avatarPreset,
        avatarPhotoUrl: avatarPhotoUrl || undefined,
        passwordSalt,
        passwordHash,
        orderIndex: existing?.orderIndex ?? members.length,
      };

      await onSaveMember(payload, isNew);
      setEditorOpen(false);
    } finally {
      setEditorSaveBusy(false);
    }
  };

  const handleDeleteCurrentMember = async () => {
    if (!editingMemberId || members.length <= 1) return;
    await onDeleteMember(editingMemberId);
    setEditorOpen(false);
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      if (authMode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        const user = await signUpWithEmail(email, password, displayName);
        if (!user.emailVerified) {
          setAuthNotice(
            'Account created! Check your inbox for a verification link so cloud sync can start across your devices.'
          );
        }
      }
      setPassword('');
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!authUser) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      await resendVerificationEmail(authUser);
      setAuthNotice('Verification email sent! Click the link in your inbox, then tap "I verified".');
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const previewMember: HouseholdMember = {
    id: editingMemberId || 'preview',
    name: memberName.trim() || 'New Member',
    roleLabel: memberRole.trim() || 'Household',
    initials: computeInitials(memberName.trim() || 'New Member'),
    avatarColor,
    avatarPreset,
    avatarPhotoUrl: avatarPhotoUrl || undefined,
  };

  return (
    <div className="space-y-6">
      {/* Real-time Account & Multi-Device Sync Card */}
      <section className="rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                isCloudSynced
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                  : 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
              }`}
            >
              {isCloudSynced ? (
                <Cloud className="w-5 h-5" />
              ) : (
                <CloudOff className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {authUser
                  ? isCloudSynced
                    ? 'Live Multi-Device Sync Active'
                    : 'Verify Email to Sync Across Devices'
                  : 'Sign In for Real-Time Multi-Device Sync'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {authUser
                  ? `Signed in as ${authUser.email || authUser.displayName}. Members, avatars, chat, groceries, and pantry update live on this account.`
                  : 'Use Google or Email/Password so your household avatars, real-time family chat, grocery list, and pantry sync across devices.'}
              </p>
            </div>
          </div>

          {authUser ? (
            <button
              type="button"
              onClick={() => void signOutAccount()}
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          ) : null}
        </div>

        {authError ? (
          <div
            role="alert"
            className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-300 leading-relaxed"
          >
            {authError}
          </div>
        ) : null}

        {authNotice ? (
          <div className="rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 px-3.5 py-2.5 text-xs text-sky-900 dark:text-sky-200 leading-relaxed">
            {authNotice}
          </div>
        ) : null}

        {!authReady ? (
          <div className="py-3 flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Checking account status…</span>
          </div>
        ) : authUser && !authUser.emailVerified ? (
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-900 dark:text-amber-200">
                Verify <strong>{authUser.email}</strong> via the link in your inbox to unlock real-time Firestore cloud sync. Local changes continue working now.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                disabled={authBusy}
                className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-xs font-medium text-amber-900 dark:text-amber-200 cursor-pointer"
              >
                Resend link
              </button>
              <button
                type="button"
                onClick={() => void onRefreshAuthUser()}
                disabled={authBusy}
                className="min-h-[38px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>I verified</span>
              </button>
            </div>
          </div>
        ) : !authUser ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
            {/* Google Sign-In */}
            <div className="lg:col-span-5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Instant Google Sign-In
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  One tap to verify and sync your Swiss pantry, avatars, chat, and errands on phone and laptop.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={authBusy}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
              >
                {authBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4 text-sky-600" />
                )}
                <span>Continue with Google</span>
              </button>
            </div>

            {/* Email / Password Sign-In or Create Account */}
            <form
              onSubmit={handleEmailSubmit}
              className="lg:col-span-7 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Mail className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                  <span>Email &amp; Password</span>
                </p>
                <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => setAuthMode('signin')}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                      authMode === 'signin'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode('signup')}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                      authMode === 'signup'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Create account
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {authMode === 'signup' ? (
                  <div className="sm:col-span-2">
                    <label htmlFor="auth-name" className="sr-only">
                      Your name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name (e.g. Lukas)"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                ) : null}
                <div>
                  <label htmlFor="auth-email" className="sr-only">
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="auth-password" className="sr-only">
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (6+ chars)"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authBusy}
                className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {authMode === 'signin'
                  ? 'Sign in with email'
                  : 'Create account & send verification'}
              </button>
            </form>
          </div>
        ) : null}
      </section>

      {/* Main Desktop Split: Household Members (left) + Real-time Household Chat (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Shared Household Members & Custom Avatars */}
        <section className="lg:col-span-5 rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-5 space-y-4 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Shared household members</span>
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Each profile is protected by its own password so only that member can edit their avatar or details.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddMember}
              className="min-h-[38px] px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add member</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {members.map((member) => {
              const isActive = member.id === activeMember.id;
              const hasPassword = Boolean(member.passwordHash && member.passwordSalt);
              const claimedCount = openErrands.filter(
                (e) => e.claimedBy === member.name
              ).length;
              const addedCount = errands.filter(
                (e) => e.addedBy === member.name
              ).length;

              return (
                <div
                  key={member.id}
                  className={`rounded-2xl border p-3.5 transition-colors flex items-center justify-between gap-2.5 ${
                    isActive
                      ? 'bg-teal-50/80 dark:bg-teal-950/35 border-teal-500 dark:border-teal-600'
                      : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSwitchMember(member.id)}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                  >
                    <MemberAvatar member={member} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {member.name}
                        </p>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/90 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                          {member.roleLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {claimedCount} claimed · {addedCount} added
                        {isActive ? (
                          <span className="ml-2 text-teal-700 dark:text-teal-300 font-semibold inline-flex items-center gap-0.5">
                            <Check className="w-3 h-3" />
                            Active
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRequestEditMember(member)}
                    aria-label={
                      hasPassword
                        ? `Unlock and edit ${member.name} avatar and profile`
                        : `Set password and edit ${member.name} avatar and profile`
                    }
                    title={
                      hasPassword
                        ? 'Password protected — enter password to edit'
                        : 'Set a password to protect and edit this profile'
                    }
                    className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {hasPassword ? (
                      <Lock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    )}
                    <Pencil className="w-3 h-3 opacity-75" />
                    <span>Edit</span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Real-Time Household Chat */}
        <div className="lg:col-span-7">
          <HouseholdChatPanel
            members={members}
            activeMember={activeMember}
            messages={familyMessages}
            isCloudSynced={isCloudSynced}
            onSwitchMember={onSwitchMember}
            onSendMessage={onSendFamilyMessage}
            onClearMessages={onClearFamilyMessages}
          />
        </div>
      </div>

      {/* Household snapshot */}
      <section className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200/80 dark:border-sky-900/60 p-4">
          <p className="text-xs text-sky-700 dark:text-sky-300 font-medium">Open errands</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {openErrands.length}
          </p>
        </div>
        <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 p-4">
          <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">Pantry items</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {pantry.length}
          </p>
        </div>
        <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/60 p-4">
          <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">Use soon</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {urgentPantryCount}
          </p>
        </div>
      </section>

      {/* Demo reset */}
      <section className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Swiss household demo data
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Restore the initial Migros, Coop, Lidl, pharmacy, and post office items anytime{isCloudSynced ? ' (updates all synced devices)' : ''}.
          </p>
        </div>
        <button
          type="button"
          onClick={onResetDemo}
          className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset demo data</span>
        </button>
      </section>

      {/* Unlock Profile Password Modal */}
      {unlockTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unlock-profile-title"
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={(e) => void handleUnlockSubmit(e)}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MemberAvatar member={unlockTarget} size="md" />
                <div className="min-w-0">
                  <h3
                    id="unlock-profile-title"
                    className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
                  >
                    Unlock {unlockTarget.name}’s profile
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Enter your password to edit or remove this profile.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUnlockTarget(null)}
                aria-label="Close unlock dialog"
                className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {unlockError ? (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300"
              >
                {unlockError}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="unlock-member-password"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Profile password
              </label>
              <div className="relative">
                <input
                  id="unlock-member-password"
                  type={unlockShowPw ? 'text' : 'password'}
                  autoFocus
                  required
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  placeholder={`Password for ${unlockTarget.name}`}
                  className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setUnlockShowPw((v) => !v)}
                  aria-label={unlockShowPw ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  {unlockShowPw ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUnlockTarget(null)}
                className="min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={unlockBusy}
                className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
              >
                {unlockBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>Unlock profile</span>
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* First-Time Password Invention Modal for Unprotected Profiles */}
      {setupTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="setup-password-title"
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={(e) => void handleSetupPasswordSubmit(e)}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MemberAvatar member={setupTarget} size="md" />
                <div className="min-w-0">
                  <h3
                    id="setup-password-title"
                    className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
                  >
                    Create password for {setupTarget.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Invent a password so only {setupTarget.name} can change this profile later.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSetupTarget(null)}
                aria-label="Close password setup"
                className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {setupError ? (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300"
              >
                {setupError}
              </div>
            ) : null}

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="setup-member-password"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Invent password (4+ characters)
                </label>
                <div className="relative">
                  <input
                    id="setup-member-password"
                    type={setupShowPw ? 'text' : 'password'}
                    autoFocus
                    required
                    minLength={4}
                    maxLength={64}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Choose a password"
                    className="w-full min-h-[42px] pl-3.5 pr-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setSetupShowPw((v) => !v)}
                    aria-label={setupShowPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {setupShowPw ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="setup-member-password-confirm"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Confirm password
                </label>
                <input
                  id="setup-member-password-confirm"
                  type={setupShowPw ? 'text' : 'password'}
                  required
                  minLength={4}
                  maxLength={64}
                  value={setupConfirm}
                  onChange={(e) => setSetupConfirm(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSetupTarget(null)}
                className="min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={setupBusy}
                className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
              >
                {setupBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-3.5 h-3.5" />
                )}
                <span>Save password &amp; edit</span>
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Member & Avatar Editor Modal */}
      {editorOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="member-editor-title"
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={(e) => void handleSaveEditor(e)}
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h3
                id="member-editor-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {editingMemberId ? `Edit ${memberName || 'member'}` : 'Add household member'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close member editor"
                className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live Avatar Preview + Photo Upload */}
            <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-4">
              <MemberAvatar member={previewMember} size="lg" />
              <div className="flex-1 min-w-[180px] space-y-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {previewMember.name} · {previewMember.roleLabel}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePhotoSelect(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoBusy}
                    className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>{photoBusy ? 'Processing…' : 'Upload photo'}</span>
                  </button>
                  {avatarPhotoUrl ? (
                    <button
                      type="button"
                      onClick={() => setAvatarPhotoUrl('')}
                      className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      Remove photo
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {editorError ? (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300"
              >
                {editorError}
              </div>
            ) : null}

            {/* Name & Role */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="member-name-input"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Name
                </label>
                <input
                  id="member-name-input"
                  type="text"
                  required
                  maxLength={60}
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="e.g. Lukas, Mia, Noah"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="member-role-input"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Role
                </label>
                <input
                  id="member-role-input"
                  type="text"
                  maxLength={40}
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value)}
                  placeholder="e.g. Partner, Roommate"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {ROLE_PRESETS.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setMemberRole(role)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                    memberRole === role
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>

            {/* Profile Password (required when adding new member; optional to change when editing) */}
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>
                    {editingMemberId
                      ? 'Change profile password (optional)'
                      : 'Invent profile password (required)'}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => setEditorShowPw((v) => !v)}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  {editorShowPw ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="member-password-input" className="sr-only">
                    Profile password
                  </label>
                  <input
                    id="member-password-input"
                    type={editorShowPw ? 'text' : 'password'}
                    required={!editingMemberId}
                    minLength={editingMemberId ? undefined : 4}
                    maxLength={64}
                    value={editorPassword}
                    onChange={(e) => setEditorPassword(e.target.value)}
                    placeholder={
                      editingMemberId
                        ? 'New password (leave blank to keep)'
                        : 'Password (4+ chars)'
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="member-password-confirm-input" className="sr-only">
                    Confirm profile password
                  </label>
                  <input
                    id="member-password-confirm-input"
                    type={editorShowPw ? 'text' : 'password'}
                    required={!editingMemberId}
                    minLength={editingMemberId ? undefined : 4}
                    maxLength={64}
                    value={editorPasswordConfirm}
                    onChange={(e) => setEditorPasswordConfirm(e.target.value)}
                    placeholder="Confirm password"
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Avatar Color Swatches */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Avatar color
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                {AVATAR_COLORS.map((c) => {
                  const selected = avatarColor === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setAvatarColor(c.id)}
                      aria-label={`Color ${c.label}`}
                      title={c.label}
                      className={`w-9 h-9 rounded-full ${c.swatchClass} flex items-center justify-center cursor-pointer transition-transform ${
                        selected
                          ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900 scale-110'
                          : 'opacity-85 hover:opacity-100'
                      }`}
                    >
                      {selected ? <Check className="w-4 h-4 text-white" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Avatar Icon Presets */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Avatar icon style
              </p>
              <div className="grid grid-cols-5 gap-2">
                {AVATAR_PRESETS.map((preset) => {
                  const selected = !avatarPhotoUrl && avatarPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setAvatarPreset(preset.id);
                        setAvatarPhotoUrl('');
                      }}
                      className={`min-h-[54px] p-2 rounded-2xl border flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                        selected
                          ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-500 text-teal-700 dark:text-teal-300'
                          : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                      }`}
                    >
                      <span className="text-xs font-bold">
                        {renderPresetGlyph(
                          preset.id,
                          previewMember.initials,
                          'w-4 h-4'
                        )}
                      </span>
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              {editingMemberId && members.length > 1 ? (
                <button
                  type="button"
                  onClick={() => void handleDeleteCurrentMember()}
                  className="min-h-[42px] px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editorSaveBusy}
                  className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {editorSaveBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : editingMemberId ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>{editingMemberId ? 'Save changes' : 'Add member'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
};
