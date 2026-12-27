import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CalendarCheck2,
  ListChecks,
  MessageCircle,
  Moon,
  Package,
  Plus,
  Sun,
  Users,
} from 'lucide-react';
import type {
  AisleCategory,
  BobWorkspaceState,
  ChatMessage,
  CookRecipe,
  ErrandItem,
  ErrandTiming,
  FamilyChatMessage,
  HouseholdMember,
  PantryItem,
  ParsedReviewItem,
} from './types/bob';
import { storage } from './services/storage';
import {
  applyReviewActions,
  buildLocalTripPlan,
  decrementPantryItem,
  deriveGentleSuggestion,
  finishPantryItem,
  updateErrandPlace,
} from './utils/pantryLogic';
import {
  parseIntentWithGemini,
  refreshTripPlanWithGemini,
} from './services/bobAi';
import { auth } from './firebase';
import {
  addChatMessageDoc,
  addFamilyMessageDoc,
  clearChatMessagesDocs,
  clearFamilyMessagesDocs,
  createErrandDoc,
  createMemberDoc,
  createPantryDoc,
  deleteErrandDoc,
  deleteMemberDoc,
  deletePantryDoc,
  ensureCloudWorkspaceInitialized,
  resetCloudWorkspaceToSeed,
  sanitizeDocId,
  subscribeToAccountWorkspace,
  syncWorkspaceMetaPatch,
  updateErrandFieldDoc,
  updateMemberDoc,
  updatePantryQuantityDoc,
} from './services/firestoreSync';
import { BobMark } from './components/BobMark';
import { MemberAvatar } from './components/MemberAvatar';
import { TodayView } from './components/TodayView';
import { ErrandsView } from './components/ErrandsView';
import { PantryView } from './components/PantryView';
import { ChatView } from './components/ChatView';
import { HouseholdView } from './components/HouseholdView';
import { AddSheet } from './components/AddSheet';
import { CookNowModal } from './components/CookNowModal';

type TabId = 'today' | 'errands' | 'pantry' | 'chat' | 'household';

const CHAT_STORAGE_KEY = 'bob_chat_messages_v1';
const FAMILY_CHAT_STORAGE_KEY = 'bob_family_chat_v1';

function loadLocalChatMessages(): ChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
  } catch {
    return [];
  }
}

function saveLocalChatMessages(msgs: ChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(msgs.slice(-60)));
  } catch {
    // Ignore storage quota issues
  }
}

function loadLocalFamilyMessages(): FamilyChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FAMILY_CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FamilyChatMessage[]) : [];
  } catch {
    return [];
  }
}

function saveLocalFamilyMessages(msgs: FamilyChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FAMILY_CHAT_STORAGE_KEY, JSON.stringify(msgs.slice(-100)));
  } catch {
    // Ignore storage quota issues
  }
}

export default function App() {
  const [state, setState] = useState<BobWorkspaceState>(() => storage.load());
  const stateRef = useRef(state);
  stateRef.current = state;

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    loadLocalChatMessages()
  );
  const [familyMessages, setFamilyMessages] = useState<FamilyChatMessage[]>(() =>
    loadLocalFamilyMessages()
  );
  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [errandsOpenMap, setErrandsOpenMap] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addInitialMode, setAddInitialMode] = useState<'voice' | 'audio' | 'receipt'>('voice');
  const [cookOpen, setCookOpen] = useState(false);
  const [isRefreshingTrip, setIsRefreshingTrip] = useState(false);
  const [tripError, setTripError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Google Maps Case A Demo Key quota state
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Firebase Auth + Real-Time Firestore Sync state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);

  const isCloudSynced = Boolean(authUser && cloudSynced);

  const activeMember =
    state.members.find((m) => m.id === state.activeMemberId) ?? state.members[0];

  const isAfterFourPm = new Date().getHours() >= 16;

  // Listen for Google Maps quota exceeded notifications
  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Sync dark mode class on <html> and persist local state
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    storage.save(state);
  }, [state]);

  // Persist local chat history when not synced to cloud
  useEffect(() => {
    if (!isCloudSynced) {
      saveLocalChatMessages(chatMessages);
    }
  }, [chatMessages, isCloudSynced]);

  useEffect(() => {
    if (!isCloudSynced) {
      saveLocalFamilyMessages(familyMessages);
    }
  }, [familyMessages, isCloudSynced]);

  // Firebase Auth listener + Firestore real-time workspace subscription
  useEffect(() => {
    let unsubWorkspace: (() => void) | null = null;
    let active = true;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubWorkspace) {
        unsubWorkspace();
        unsubWorkspace = null;
      }
      if (!active) return;

      setAuthUser(user);
      setAuthReady(true);

      if (!user) {
        setCloudSynced(false);
        return;
      }

      try {
        await ensureCloudWorkspaceInitialized(user, stateRef.current);
        if (!active) return;

        let latestMeta: {
          primaryMemberName: string;
          partnerMemberName: string;
          activeMemberId: string;
          theme: 'light' | 'dark';
          suggestionDismissed: boolean;
        } | null = null;
        let latestMembers: HouseholdMember[] = stateRef.current.members;
        let latestPantry: PantryItem[] = stateRef.current.pantry;
        let latestErrands: ErrandItem[] = stateRef.current.errands;
        let hasMembers = false;
        let hasPantry = false;
        let hasErrands = false;

        const applyCloudSnapshot = () => {
          setState((prev) => {
            const members =
              hasMembers && latestMembers.length > 0
                ? latestMembers
                : prev.members;
            const pantry = hasPantry ? latestPantry : prev.pantry;
            const errands = hasErrands ? latestErrands : prev.errands;
            const nextTrip = buildLocalTripPlan(errands, pantry);
            const rawSuggestion = deriveGentleSuggestion(pantry, errands);
            const dismissed = latestMeta
              ? latestMeta.suggestionDismissed
              : Boolean(prev.suggestion?.dismissed);

            const candidateActiveId = latestMeta
              ? latestMeta.activeMemberId
              : prev.activeMemberId;
            const activeMemberId = members.some((m) => m.id === candidateActiveId)
              ? candidateActiveId
              : members[0]?.id || 'mem_you';

            return {
              ...prev,
              members,
              activeMemberId,
              theme: latestMeta ? latestMeta.theme : prev.theme,
              pantry,
              errands,
              tripPlan: nextTrip,
              suggestion: rawSuggestion
                ? { ...rawSuggestion, dismissed }
                : null,
              lastSyncedAt: new Date().toISOString(),
            };
          });
        };

        unsubWorkspace = subscribeToAccountWorkspace(user.uid, {
          onMeta: (meta) => {
            latestMeta = meta;
            setCloudSynced(true);
            applyCloudSnapshot();
          },
          onMembers: (members) => {
            if (members.length > 0) {
              latestMembers = members;
              hasMembers = true;
              setCloudSynced(true);
              applyCloudSnapshot();
            }
          },
          onPantry: (items) => {
            latestPantry = items;
            hasPantry = true;
            setCloudSynced(true);
            applyCloudSnapshot();
          },
          onErrands: (items) => {
            latestErrands = items;
            hasErrands = true;
            setCloudSynced(true);
            applyCloudSnapshot();
          },
          onMessages: (msgs) => {
            setChatMessages(msgs);
          },
          onFamilyMessages: (msgs) => {
            setFamilyMessages(msgs);
          },
          onError: (err) => {
            setToast(
              err.message.includes('permission')
                ? 'Cloud sync paused — check permissions.'
                : 'Cloud sync interrupted. Working locally.'
            );
          },
        });
      } catch (err) {
        setCloudSynced(false);
        setToast(
          err instanceof Error
            ? 'Could not connect cloud workspace; using local data.'
            : 'Using local workspace.'
        );
      }
    });

    return () => {
      active = false;
      unsubAuth();
      if (unsubWorkspace) unsubWorkspace();
    };
  }, []);

  // Auto-dismiss quiet toast
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = (msg: string) => setToast(msg);

  const reportCloudSyncError = (err: unknown) => {
    console.error('Cloud sync write error:', err);
    setToast('Cloud sync failed — changes saved locally only.');
  };

  const cloudUid = authUser ? authUser.uid : null;

  const updateWithTrip = (
    updater: (prev: BobWorkspaceState) => BobWorkspaceState
  ) => {
    setState((prev) => {
      const next = updater(prev);
      const nextTrip = buildLocalTripPlan(next.errands, next.pantry);
      return {
        ...next,
        tripPlan: nextTrip,
      };
    });
  };

  const handleAcceptSuggestion = () => {
    if (!state.suggestion) return;
    const itemsToAdd = state.suggestion.itemsToAdd;
    const nowIso = new Date().toISOString();
    const added: ErrandItem[] = itemsToAdd.map((item, idx) => ({
      id: `err_sug_${Date.now()}_${idx}`,
      title: item.title,
      type: 'grocery',
      place: item.place,
      category: item.category,
      quantity: item.quantity ?? 1,
      unit: item.unit ?? 'pcs',
      priceChf: item.priceChf,
      timing: 'today',
      checked: false,
      addedBy: activeMember.name,
      claimedBy: null,
      createdAt: nowIso,
    }));

    updateWithTrip((prev) => {
      const nextErrands = [...added, ...prev.errands];
      return {
        ...prev,
        errands: nextErrands,
        suggestion: deriveGentleSuggestion(prev.pantry, nextErrands),
      };
    });

    if (cloudUid) {
      added.forEach((item) => {
        void createErrandDoc(cloudUid, item).catch(reportCloudSyncError);
      });
    }

    showToast(`Added ${itemsToAdd.map((i) => i.title).join(' & ')} to Migros.`);
  };

  const handleDismissSuggestion = () => {
    setState((prev) => ({
      ...prev,
      suggestion: prev.suggestion ? { ...prev.suggestion, dismissed: true } : null,
    }));
    if (cloudUid) {
      void syncWorkspaceMetaPatch(cloudUid, { suggestionDismissed: true }).catch(reportCloudSyncError);
    }
  };

  const handleRefreshTrip = async () => {
    setIsRefreshingTrip(true);
    setTripError(null);
    try {
      const aiPlan = await refreshTripPlanWithGemini(state.errands, state.pantry);
      setState((prev) => ({
        ...prev,
        tripPlan: aiPlan,
      }));
      showToast('Bob updated today’s trip order.');
    } catch (err) {
      setTripError(
        err instanceof Error ? err.message : 'Could not refresh trip plan.'
      );
    } finally {
      setIsRefreshingTrip(false);
    }
  };

  const handleToggleErrand = (id: string) => {
    const target = state.errands.find((i) => i.id === id);
    const nextChecked = target ? !target.checked : true;
    updateWithTrip((prev) => ({
      ...prev,
      errands: prev.errands.map((item) =>
        item.id === id ? { ...item, checked: !item.checked } : item
      ),
    }));
    if (cloudUid) {
      void updateErrandFieldDoc(cloudUid, id, { checked: nextChecked }).catch(reportCloudSyncError);
    }
  };

  const handleClaimErrand = (id: string) => {
    const target = state.errands.find((i) => i.id === id);
    const nextClaim =
      target?.claimedBy === activeMember.name ? null : activeMember.name;
    setState((prev) => ({
      ...prev,
      errands: prev.errands.map((item) =>
        item.id === id ? { ...item, claimedBy: nextClaim } : item
      ),
    }));
    if (cloudUid) {
      void updateErrandFieldDoc(cloudUid, id, { claimedBy: nextClaim }).catch(reportCloudSyncError);
    }
  };

  const handleDeleteErrand = (id: string) => {
    updateWithTrip((prev) => ({
      ...prev,
      errands: prev.errands.filter((item) => item.id !== id),
    }));
    if (cloudUid) {
      void deleteErrandDoc(cloudUid, id).catch(reportCloudSyncError);
    }
  };

  const handleChangeErrandPlace = (id: string, nextPlace: string) => {
    const trimmedPlace = nextPlace.trim();
    if (!trimmedPlace) return;
    const target = stateRef.current.errands.find((item) => item.id === id);
    if (target && target.place === trimmedPlace) return;
    updateWithTrip((prev) => ({
      ...prev,
      errands: updateErrandPlace(prev.errands, id, trimmedPlace),
    }));
    if (cloudUid) {
      void updateErrandFieldDoc(cloudUid, id, { place: trimmedPlace }).catch(reportCloudSyncError);
    }
  };

  const handleQuickAddText = async (
    text: string,
    timing: ErrandTiming,
    placeOverride?: string
  ) => {
    try {
      const parsed = await parseIntentWithGemini(text);
      if (parsed.length > 0) {
        const adjusted: ParsedReviewItem[] = parsed.map((item) => ({
          ...item,
          kind: item.kind === 'pantry_add' ? 'grocery_need' : item.kind,
          timing,
          place: placeOverride || item.place,
        }));
        const beforeIds = new Set(stateRef.current.errands.map((e) => e.id));
        const nextSnapshot = applyReviewActions(
          stateRef.current,
          adjusted,
          activeMember.name
        );
        const createdErrands = nextSnapshot.errands.filter(
          (e) => !beforeIds.has(e.id)
        );
        updateWithTrip((prev) => applyReviewActions(prev, adjusted, activeMember.name));
        if (cloudUid) {
          createdErrands.forEach((e) => {
            void createErrandDoc(cloudUid, e).catch(reportCloudSyncError);
          });
        }
        showToast(`Added ${adjusted.length} item${adjusted.length > 1 ? 's' : ''}.`);
        return;
      }
    } catch {
      // Fallback for offline instant single errand add
    }

    const nowIso = new Date().toISOString();
    const fallbackErrand: ErrandItem = {
      id: `err_${Date.now()}`,
      title: text,
      type:
        placeOverride &&
        !['migros', 'coop', 'lidl'].includes(placeOverride.toLowerCase())
          ? 'errand'
          : 'grocery',
      place: placeOverride || 'Migros',
      category: 'Pantry',
      timing,
      checked: false,
      addedBy: activeMember.name,
      claimedBy: null,
      createdAt: nowIso,
    };

    updateWithTrip((prev) => ({
      ...prev,
      errands: [fallbackErrand, ...prev.errands],
    }));
    if (cloudUid) {
      void createErrandDoc(cloudUid, fallbackErrand).catch(reportCloudSyncError);
    }
    showToast(`Added "${text}".`);
  };

  const handleUsedSome = (id: string) => {
    const target = state.pantry.find((p) => p.id === id);
    const { nextPantry, removed } = decrementPantryItem(state.pantry, id);
    const updatedItem = nextPantry.find((p) => p.id === id);

    updateWithTrip((prev) => {
      const dec = decrementPantryItem(prev.pantry, id);
      return {
        ...prev,
        pantry: dec.nextPantry,
        suggestion: deriveGentleSuggestion(dec.nextPantry, prev.errands),
      };
    });

    if (cloudUid) {
      if (removed) {
        void deletePantryDoc(cloudUid, id).catch(reportCloudSyncError);
      } else if (updatedItem) {
        void updatePantryQuantityDoc(cloudUid, id, updatedItem.quantity).catch(reportCloudSyncError);
      }
    }

    if (target) {
      showToast(`Updated ${target.name}.`);
    }
  };

  const handleFinished = (id: string) => {
    const target = state.pantry.find((p) => p.id === id);
    const beforeErrandIds = new Set(state.errands.map((e) => e.id));
    const afterFinish = finishPantryItem(state, id, activeMember.name);
    const createdErrands = afterFinish.errands.filter(
      (e) => !beforeErrandIds.has(e.id)
    );

    updateWithTrip((prev) => {
      const next = finishPantryItem(prev, id, activeMember.name);
      return {
        ...next,
        suggestion: deriveGentleSuggestion(next.pantry, next.errands),
      };
    });

    if (cloudUid) {
      void deletePantryDoc(cloudUid, id).catch(reportCloudSyncError);
      createdErrands.forEach((e) => {
        void createErrandDoc(cloudUid, e).catch(reportCloudSyncError);
      });
    }

    if (target) {
      showToast(`Finished ${target.name} — added to Errands.`);
    }
  };

  const handleConfirmReviewedItems = (items: ParsedReviewItem[]) => {
    const count = items.filter((i) => i.confirmed && i.name.trim()).length;
    const beforePantryIds = new Set(stateRef.current.pantry.map((p) => p.id));
    const beforeErrandIds = new Set(stateRef.current.errands.map((e) => e.id));
    const previewNext = applyReviewActions(
      stateRef.current,
      items,
      activeMember.name
    );
    const newPantryDocs = previewNext.pantry.filter(
      (p) => !beforePantryIds.has(p.id)
    );
    const newErrandDocs = previewNext.errands.filter(
      (e) => !beforeErrandIds.has(e.id)
    );

    updateWithTrip((prev) => {
      const next = applyReviewActions(prev, items, activeMember.name);
      return {
        ...next,
        suggestion: deriveGentleSuggestion(next.pantry, next.errands),
      };
    });

    if (cloudUid) {
      newPantryDocs.forEach((p) => {
        void createPantryDoc(cloudUid, p).catch(reportCloudSyncError);
      });
      newErrandDocs.forEach((e) => {
        void createErrandDoc(cloudUid, e).catch(reportCloudSyncError);
      });
    }

    showToast(`Saved ${count} item${count === 1 ? '' : 's'} to Bob.`);
  };

  const handleCookRecipe = (recipe: CookRecipe) => {
    const touchedIds = new Set<string>();
    let simulatedPantry = state.pantry;
    for (const ing of recipe.ingredients) {
      if (ing.isStaple) continue;
      const matched =
        simulatedPantry.find((p) => p.id === ing.pantryItemId) ??
        simulatedPantry.find(
          (p) =>
            p.name.toLowerCase().includes(ing.name.toLowerCase()) ||
            ing.name.toLowerCase().includes(p.name.toLowerCase())
        );
      if (matched) {
        touchedIds.add(matched.id);
        simulatedPantry = decrementPantryItem(
          simulatedPantry,
          matched.id
        ).nextPantry;
      }
    }

    updateWithTrip((prev) => {
      let nextPantry = prev.pantry;
      for (const ing of recipe.ingredients) {
        if (ing.isStaple) continue;
        const matched =
          nextPantry.find((p) => p.id === ing.pantryItemId) ??
          nextPantry.find(
            (p) =>
              p.name.toLowerCase().includes(ing.name.toLowerCase()) ||
              ing.name.toLowerCase().includes(p.name.toLowerCase())
          );
        if (matched) {
          nextPantry = decrementPantryItem(nextPantry, matched.id).nextPantry;
        }
      }
      return {
        ...prev,
        pantry: nextPantry,
        suggestion: deriveGentleSuggestion(nextPantry, prev.errands),
      };
    });

    if (cloudUid) {
      touchedIds.forEach((id) => {
        const after = simulatedPantry.find((p) => p.id === id);
        if (!after) {
          void deletePantryDoc(cloudUid, id).catch(reportCloudSyncError);
        } else {
          void updatePantryQuantityDoc(cloudUid, id, after.quantity).catch(reportCloudSyncError);
        }
      });
    }

    showToast(`Logged "${recipe.title}" and updated pantry.`);
  };

  const handleAddMissingToErrands = (
    items: Array<{
      name: string;
      place: string;
      category: AisleCategory;
      priceChf?: number;
    }>
  ) => {
    const nowIso = new Date().toISOString();
    const added: ErrandItem[] = items.map((m, idx) => ({
      id: `err_cook_${Date.now()}_${idx}`,
      title: m.name,
      type: 'grocery' as const,
      place: m.place || 'Migros',
      category: m.category || 'Pantry',
      priceChf: m.priceChf,
      timing: 'today' as const,
      checked: false,
      addedBy: activeMember.name,
      claimedBy: null,
      createdAt: nowIso,
    }));

    updateWithTrip((prev) => ({
      ...prev,
      errands: [...added, ...prev.errands],
    }));

    if (cloudUid) {
      added.forEach((item) => {
        void createErrandDoc(cloudUid, item).catch(reportCloudSyncError);
      });
    }

    showToast(`Added ${items.length} missing item${items.length > 1 ? 's' : ''} to Errands.`);
  };

  const handleAddChatMessages = async (newMsgs: ChatMessage[]) => {
    setChatMessages((prev) => [...prev, ...newMsgs]);
    if (cloudUid) {
      for (const msg of newMsgs) {
        await addChatMessageDoc(cloudUid, msg).catch(reportCloudSyncError);
      }
    }
  };

  const handleClearChatMessages = async () => {
    setChatMessages([]);
    if (cloudUid) {
      await clearChatMessagesDocs(cloudUid).catch(reportCloudSyncError);
    } else {
      saveLocalChatMessages([]);
    }
    showToast('Cleared Bob chat history.');
  };

  const handleSwitchMember = (id: string) => {
    const exists = stateRef.current.members.some((m) => m.id === id);
    const nextId = exists ? id : stateRef.current.members[0]?.id || 'mem_you';
    setState((prev) => ({ ...prev, activeMemberId: nextId }));
    if (cloudUid) {
      void syncWorkspaceMetaPatch(cloudUid, {
        activeMemberId: sanitizeDocId(nextId),
      }).catch(reportCloudSyncError);
    }
  };

  const handleSaveMember = async (member: HouseholdMember, isNew: boolean) => {
    const cleanId = sanitizeDocId(member.id);
    const normalized: HouseholdMember = {
      ...member,
      id: cleanId,
      orderIndex: member.orderIndex ?? stateRef.current.members.length,
    };

    setState((prev) => {
      const nextMembers = isNew
        ? [...prev.members, normalized]
        : prev.members.map((m) => (m.id === cleanId ? normalized : m));
      return {
        ...prev,
        members: nextMembers,
      };
    });

    if (cloudUid) {
      if (isNew) {
        await createMemberDoc(
          cloudUid,
          normalized,
          normalized.orderIndex ?? 0
        ).catch(reportCloudSyncError);
      } else {
        await updateMemberDoc(
          cloudUid,
          normalized,
          normalized.orderIndex ?? 0
        ).catch(reportCloudSyncError);
      }
    }

    showToast(
      isNew
        ? `Added ${normalized.name} to your household.`
        : `Updated ${normalized.name}'s profile & avatar.`
    );
  };

  const handleDeleteMember = async (memberId: string) => {
    if (stateRef.current.members.length <= 1) return;
    const remaining = stateRef.current.members.filter((m) => m.id !== memberId);
    const fallbackId = remaining[0]?.id || 'mem_you';
    const switchingActive = stateRef.current.activeMemberId === memberId;
    const removed = stateRef.current.members.find((m) => m.id === memberId);

    setState((prev) => ({
      ...prev,
      members: prev.members.filter((m) => m.id !== memberId),
      activeMemberId: switchingActive ? fallbackId : prev.activeMemberId,
    }));

    if (cloudUid) {
      await deleteMemberDoc(cloudUid, memberId).catch(reportCloudSyncError);
      if (switchingActive) {
        await syncWorkspaceMetaPatch(cloudUid, {
          activeMemberId: sanitizeDocId(fallbackId),
        }).catch(reportCloudSyncError);
      }
    }

    if (removed) {
      showToast(`Removed ${removed.name} from household.`);
    }
  };

  const handleSendFamilyMessage = async (
    text: string,
    senderOverride?: HouseholdMember
  ) => {
    const sender = senderOverride ?? activeMember;
    const msg: FamilyChatMessage = {
      id: `fmsg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      senderMemberId: sender.id,
      senderName: sender.name,
      senderInitials: sender.initials,
      senderAvatarPreset: sender.avatarPreset,
      senderAvatarColor: sender.avatarColor,
      senderAvatarPhotoUrl: sender.avatarPhotoUrl,
      text: text.trim(),
      createdAtIso: new Date().toISOString(),
    };
    setFamilyMessages((prev) => [...prev, msg]);
    if (cloudUid) {
      await addFamilyMessageDoc(cloudUid, msg).catch(reportCloudSyncError);
    }
  };

  const handleClearFamilyMessages = async () => {
    setFamilyMessages([]);
    if (cloudUid) {
      await clearFamilyMessagesDocs(cloudUid).catch(reportCloudSyncError);
    } else {
      saveLocalFamilyMessages([]);
    }
    showToast('Cleared household chat.');
  };

  const openCount = state.errands.filter((e) => !e.checked).length;

  const navItems: Array<{
    id: TabId;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    activeAccent: string;
  }> = [
    {
      id: 'today',
      label: 'Today',
      shortLabel: 'Today',
      icon: CalendarCheck2,
      activeAccent: 'border-emerald-600 dark:border-emerald-400',
    },
    {
      id: 'errands',
      label: 'Errands',
      shortLabel: 'Errands',
      icon: ListChecks,
      activeAccent: 'border-sky-600 dark:border-sky-400',
    },
    {
      id: 'pantry',
      label: 'Pantry',
      shortLabel: 'Pantry',
      icon: Package,
      activeAccent: 'border-amber-500 dark:border-amber-400',
    },
    {
      id: 'chat',
      label: 'Ask Bob',
      shortLabel: 'Ask Bob',
      icon: MessageCircle,
      activeAccent: 'border-violet-600 dark:border-violet-400',
    },
    {
      id: 'household',
      label: 'Household',
      shortLabel: 'Family',
      icon: Users,
      activeAccent: 'border-indigo-600 dark:border-indigo-400',
    },
  ];

  const tabMeta: Record<TabId, { title: string; subtitle: string }> = {
    today: {
      title: 'Today',
      subtitle: 'Your errand & pantry brain.',
    },
    errands: {
      title: 'Errands',
      subtitle: 'Grouped by store, sorted by aisle, with live trip map.',
    },
    pantry: {
      title: 'Pantry',
      subtitle: 'Freshness tracked quietly in the background.',
    },
    chat: {
      title: 'Ask Bob',
      subtitle: 'Universal AI assistant for every question.',
    },
    household: {
      title: 'Household',
      subtitle: 'Real-time account sync and shared member tools.',
    },
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7F8] dark:bg-[#0F1318] text-slate-900 dark:text-slate-100">
      {/* Top Bar — Clean 3-zone contract (56px) */}
      <header className="sticky top-0 z-30 h-14 bg-[#F4F7F8]/90 dark:bg-[#0F1318]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
          {/* Zone 1: Brand */}
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BobMark size={28} />
            <span className="text-lg font-bold tracking-tight font-display">
              Bob
            </span>
          </button>

          {/* Zone 2: Desktop Nav */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-5"
          >
            {navItems.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setErrandsOpenMap(false);
                    setActiveTab(tab.id);
                  }}
                  className={`min-h-[40px] px-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? `${tab.activeAccent} text-slate-900 dark:text-slate-100`
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                  {tab.id === 'errands' && openCount > 0 ? (
                    <span className="ml-1.5 text-xs text-sky-600 dark:text-sky-400 font-semibold tabular-nums">
                      {openCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme Toggle + Active Member indicator */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('household')}
              aria-label={`Active household member: ${activeMember.name}`}
              className="min-h-[40px] pl-1.5 pr-2.5 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <MemberAvatar member={activeMember} size="xs" />
              <span>{activeMember.name}</span>
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isCloudSynced ? 'bg-emerald-500' : 'bg-sky-500'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => {
                const nextTheme = state.theme === 'light' ? 'dark' : 'light';
                setState((prev) => ({
                  ...prev,
                  theme: nextTheme,
                }));
                if (cloudUid) {
                  void syncWorkspaceMetaPatch(cloudUid, { theme: nextTheme }).catch(reportCloudSyncError);
                }
              }}
              aria-label={
                state.theme === 'light'
                  ? 'Switch to dark mode'
                  : 'Switch to light mode'
              }
              className="min-h-[44px] min-w-[44px] rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
            >
              {state.theme === 'light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Google Maps Case A Demo Key Sticky Quota Banner */}
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-14 z-20 flex items-center justify-between gap-4 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950"
        >
          <div>
            <strong>Quota Exceeded</strong> — The Maps demo quota was reached. Use your own Google Cloud API key to continue:{' '}
            <a
              href="https://console.cloud.google.com/google/maps-apis"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium underline"
            >
              Billing &amp; Keys
            </a>
          </div>
          <button
            type="button"
            onClick={() => setGmpQuotaExceeded(false)}
            className="text-xs font-medium underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 pb-32 md:pb-12">
        <div className="mb-5 flex items-baseline justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {tabMeta[activeTab].title}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {tabMeta[activeTab].subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setAddInitialMode('voice');
              setAddOpen(true);
            }}
            className="hidden md:inline-flex min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 hover:from-emerald-700 hover:via-teal-700 hover:to-sky-700 text-white text-sm font-medium items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add, audio or scan</span>
          </button>
        </div>

        {activeTab === 'today' ? (
          <TodayView
            suggestion={state.suggestion}
            tripPlan={state.tripPlan}
            pantry={state.pantry}
            isAfterFourPm={isAfterFourPm}
            isRefreshingTrip={isRefreshingTrip}
            tripError={tripError}
            onAcceptSuggestion={handleAcceptSuggestion}
            onDismissSuggestion={handleDismissSuggestion}
            onOpenCookNow={() => setCookOpen(true)}
            onOpenErrands={(openMap) => {
              setErrandsOpenMap(Boolean(openMap));
              setActiveTab('errands');
            }}
            onOpenPantry={() => setActiveTab('pantry')}
            onOpenChat={() => setActiveTab('chat')}
            onRefreshTrip={() => void handleRefreshTrip()}
          />
        ) : activeTab === 'errands' ? (
          <ErrandsView
            errands={state.errands}
            activeMember={activeMember}
            tripPlan={state.tripPlan}
            initialShowMap={errandsOpenMap}
            onToggleErrand={handleToggleErrand}
            onClaimErrand={handleClaimErrand}
            onDeleteErrand={handleDeleteErrand}
            onChangeErrandPlace={handleChangeErrandPlace}
            onQuickAddText={handleQuickAddText}
            onOpenVoiceAdd={() => {
              setAddInitialMode('voice');
              setAddOpen(true);
            }}
          />
        ) : activeTab === 'pantry' ? (
          <PantryView
            pantry={state.pantry}
            onUsedSome={handleUsedSome}
            onFinished={handleFinished}
          />
        ) : activeTab === 'chat' ? (
          <ChatView
            messages={chatMessages}
            pantry={state.pantry}
            errands={state.errands}
            members={state.members}
            activeMember={activeMember}
            familyMessages={familyMessages}
            isCloudSynced={isCloudSynced}
            onAddMessages={handleAddChatMessages}
            onClearMessages={handleClearChatMessages}
            onSwitchMember={handleSwitchMember}
            onSendFamilyMessage={handleSendFamilyMessage}
            onClearFamilyMessages={handleClearFamilyMessages}
          />
        ) : (
          <HouseholdView
            members={state.members}
            activeMemberId={state.activeMemberId}
            errands={state.errands}
            pantry={state.pantry}
            familyMessages={familyMessages}
            authUser={authUser}
            authReady={authReady}
            isCloudSynced={isCloudSynced}
            onSwitchMember={handleSwitchMember}
            onSaveMember={handleSaveMember}
            onDeleteMember={handleDeleteMember}
            onSendFamilyMessage={handleSendFamilyMessage}
            onClearFamilyMessages={handleClearFamilyMessages}
            onResetDemo={() => {
              if (cloudUid) {
                void resetCloudWorkspaceToSeed(cloudUid)
                  .then((seeded) => {
                    setState(seeded);
                    showToast('Restored Swiss household demo data across devices.');
                  })
                  .catch(() => {
                    showToast('Could not reset cloud demo right now.');
                  });
              } else {
                const reset = storage.reset();
                setState(reset);
                showToast('Restored Swiss household demo data.');
              }
            }}
          />
        )}
      </main>

      {/* Quiet Toast */}
      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg whitespace-nowrap"
        >
          {toast}
        </div>
      ) : null}

      {/* Floating Add Button (Mobile & Tablet, hidden in Ask Bob & Household so chat composers stay clear) */}
      {activeTab !== 'chat' && activeTab !== 'household' ? (
        <button
          type="button"
          onClick={() => {
            setAddInitialMode('voice');
            setAddOpen(true);
          }}
          aria-label="Add receipt, voice note, or errand"
          className="md:hidden fixed right-4 bottom-20 z-40 h-[52px] px-4 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 hover:from-emerald-700 hover:to-sky-700 text-white shadow-lg flex items-center gap-2 text-sm font-semibold active:scale-95 transition-transform cursor-pointer"
        >
          <Plus className="w-5 h-5" />
          <span>Add</span>
        </button>
      ) : null}

      {/* Mobile Bottom Tab Bar — Fixed 60px (with top 56px total sticky < 15% of 844px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#13181F]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-[60px]">
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setErrandsOpenMap(false);
                  setActiveTab(tab.id);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium tracking-tight">
                  {tab.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <AddSheet
        open={addOpen}
        initialMode={addInitialMode}
        onClose={() => setAddOpen(false)}
        onConfirmItems={handleConfirmReviewedItems}
      />

      <CookNowModal
        open={cookOpen}
        pantry={state.pantry}
        onClose={() => setCookOpen(false)}
        onCookRecipe={handleCookRecipe}
        onAddMissingToErrands={handleAddMissingToErrands}
      />
    </div>
  );
}
