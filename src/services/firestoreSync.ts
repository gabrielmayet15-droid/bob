import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type {
  AvatarColorId,
  AvatarPresetId,
  BobWorkspaceState,
  ChatMessage,
  ErrandItem,
  FamilyChatMessage,
  HouseholdMember,
  PantryItem,
} from '../types/bob';
import { createSeedState } from '../data/seed';
import {
  buildLocalTripPlan,
  deriveGentleSuggestion,
} from '../utils/pantryLogic';
import { computeInitials } from '../components/MemberAvatar';
import { resolveDefaultMemberName } from './bobAi';

export function sanitizeDocId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  return cleaned || `doc_${Date.now()}`;
}

function clampText(val: string, maxLen: number, fallback = ''): string {
  const trimmed = (val || fallback).trim();
  return (trimmed || fallback).slice(0, maxLen);
}

export function formatFirebaseAuthError(err: unknown): {
  message: string;
  needsEmailProviderEnable: boolean;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (code === 'auth/operation-not-allowed') {
    return {
      message:
        'Email/Password sign-in is not enabled yet in Firebase Console. Open Authentication > Sign-in method for project bob-errand-pantry-brain to enable Email/Password, or use Google Sign-In right away.',
      needsEmailProviderEnable: true,
    };
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return {
      message: 'Incorrect email or password. Please check your credentials.',
      needsEmailProviderEnable: false,
    };
  }
  if (code === 'auth/user-not-found') {
    return {
      message: 'No account found with that email. Switch to Create account to sign up.',
      needsEmailProviderEnable: false,
    };
  }
  if (code === 'auth/email-already-in-use') {
    return {
      message: 'An account already exists with this email. Try signing in instead.',
      needsEmailProviderEnable: false,
    };
  }
  if (code === 'auth/weak-password') {
    return {
      message: 'Password must be at least 6 characters.',
      needsEmailProviderEnable: false,
    };
  }
  if (code === 'auth/popup-closed-by-user') {
    return {
      message: 'Sign-in window was closed before completing.',
      needsEmailProviderEnable: false,
    };
  }
  return {
    message: msg || 'Authentication failed. Please try again.',
    needsEmailProviderEnable: false,
  };
}

export async function signInWithGooglePopup(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

const VALID_CATEGORIES = new Set([
  'Produce',
  'Bakery',
  'Meat & Fish',
  'Dairy',
  'Pantry',
  'Frozen',
  'Household',
  'Other',
]);

const VALID_TIMINGS = new Set(['today', 'this_week', 'anytime']);

function normalizeCategory(raw: string | undefined, fallback: string): string {
  return raw && VALID_CATEGORIES.has(raw) ? raw : fallback;
}

function normalizeTiming(raw: string | undefined): string {
  return raw && VALID_TIMINGS.has(raw) ? raw : 'today';
}

// Holds display names entered during signUpWithEmail so onAuthStateChanged
// can read them immediately before updateProfile() finishes.
const pendingSignupDisplayNames = new Map<string, string>();

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const cleanEmail = email.trim();
  const cleanName = displayName.trim() ? clampText(displayName, 60, 'You') : '';
  if (cleanName) {
    pendingSignupDisplayNames.set(cleanEmail.toLowerCase(), cleanName);
  }
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    if (cleanName) {
      await updateProfile(cred.user, {
        displayName: cleanName,
      });
    }
    return cred.user;
  } finally {
    pendingSignupDisplayNames.delete(cleanEmail.toLowerCase());
  }
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

function buildPantryDocPayload(
  uid: string,
  item: PantryItem,
  includeCreatedAt: boolean
) {
  const base: Record<string, unknown> = {
    ownerUid: uid,
    workspaceId: uid,
    name: clampText(item.name, 120, 'Item'),
    quantity: Math.max(0.01, Math.min(100000, Number(item.quantity) || 1)),
    unit: clampText(item.unit, 24, 'pcs'),
    category: normalizeCategory(item.category, 'Pantry'),
    boughtAt: clampText(item.boughtAt, 40, new Date().toISOString()),
    shelfLifeDays: Math.max(1, Math.min(3650, Math.round(item.shelfLifeDays || 7))),
    addedBy: clampText(item.addedBy, 60, 'You'),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    base.createdAt = serverTimestamp();
  }
  if (item.store && item.store.trim()) {
    base.store = clampText(item.store, 80);
  }
  if (typeof item.priceChf === 'number' && !Number.isNaN(item.priceChf) && item.priceChf >= 0) {
    base.priceChf = Math.min(100000, item.priceChf);
  }
  if (typeof item.lowThreshold === 'number' && !Number.isNaN(item.lowThreshold) && item.lowThreshold >= 0) {
    base.lowThreshold = Math.min(10000, item.lowThreshold);
  }

  return base;
}

function buildErrandDocPayload(
  uid: string,
  item: ErrandItem,
  includeCreatedAt: boolean
) {
  const base: Record<string, unknown> = {
    ownerUid: uid,
    workspaceId: uid,
    title: clampText(item.title, 160, 'Errand'),
    type: item.type === 'errand' ? 'errand' : 'grocery',
    place: clampText(item.place, 100, 'Migros'),
    category: normalizeCategory(item.category, 'Other'),
    timing: normalizeTiming(item.timing),
    checked: Boolean(item.checked),
    addedBy: clampText(item.addedBy, 60, 'You'),
    createdAtIso: clampText(item.createdAt, 40, new Date().toISOString()),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    base.createdAt = serverTimestamp();
  }
  if (typeof item.quantity === 'number' && item.quantity > 0) {
    base.quantity = Math.min(100000, item.quantity);
  }
  if (item.unit && item.unit.trim()) {
    base.unit = clampText(item.unit, 24);
  }
  if (typeof item.priceChf === 'number' && !Number.isNaN(item.priceChf) && item.priceChf >= 0) {
    base.priceChf = Math.min(100000, item.priceChf);
  }
  base.claimedBy = item.claimedBy ? clampText(item.claimedBy, 60) : null;

  return base;
}

function buildMemberDocPayload(
  uid: string,
  member: HouseholdMember,
  orderIndex: number,
  includeCreatedAt: boolean
) {
  const base: Record<string, unknown> = {
    ownerUid: uid,
    workspaceId: uid,
    name: clampText(member.name, 60, 'Member'),
    roleLabel: clampText(member.roleLabel, 40, 'Household'),
    initials: clampText(member.initials, 4, 'M'),
    avatarPreset: clampText(member.avatarPreset || 'initials', 32, 'initials'),
    avatarColor: clampText(member.avatarColor || 'sky', 32, 'sky'),
    avatarPhotoUrl:
      member.avatarPhotoUrl && member.avatarPhotoUrl.length <= 78000
        ? member.avatarPhotoUrl
        : '',
    orderIndex: Math.max(0, Math.min(1000, Math.round(orderIndex))),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    base.createdAt = serverTimestamp();
  }

  return base;
}

export async function ensureCloudWorkspaceInitialized(
  user: User,
  localState: BobWorkspaceState
): Promise<void> {
  const uid = sanitizeDocId(user.uid);
  const profileRef = doc(db, `users/${uid}/private/profile`);
  const wsRef = doc(db, `workspaces/${uid}`);
  const pendingName = user.email
    ? pendingSignupDisplayNames.get(user.email.trim().toLowerCase())
    : undefined;
  const effectiveDisplayName = user.displayName || pendingName || null;
  const resolvedName = clampText(
    await resolveDefaultMemberName({
      email: user.email,
      displayName: effectiveDisplayName,
    }),
    60,
    'You'
  );
  const singleMember: HouseholdMember = {
    id: 'mem_you',
    name: resolvedName,
    roleLabel: 'You',
    initials: computeInitials(resolvedName),
    avatarPreset: localState.members[0]?.avatarPreset || 'mountain',
    avatarColor: localState.members[0]?.avatarColor || 'sky',
    orderIndex: 0,
  };

  try {
    const profileSnap = await getDoc(profileRef);
    const providerId = user.providerData?.[0]?.providerId || 'password';
    if (!profileSnap.exists()) {
      await setDoc(profileRef, {
        uid,
        email: clampText(user.email || `${uid}@bob.app`, 160),
        displayName: clampText(effectiveDisplayName || resolvedName, 80),
        provider: clampText(providerId, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/private/profile`);
  }

  try {
    let wsExists = false;
    try {
      const wsSnap = await getDoc(wsRef);
      wsExists = wsSnap.exists();
    } catch (readErr) {
      const code =
        typeof readErr === 'object' && readErr !== null && 'code' in readErr
          ? String((readErr as { code: unknown }).code)
          : '';
      if (code === 'permission-denied') {
        // Firestore rules that check resource.data.ownerUid without a null guard
        // reject getDoc on a non-existent workspace doc; proceed to create it.
        wsExists = false;
      } else {
        throw readErr;
      }
    }

    if (!wsExists) {
      // Create the parent workspace doc first so subcollection security rules
      // (which check exists(/workspaces/{uid})) succeed when seeding items.
      await setDoc(wsRef, {
        ownerUid: uid,
        primaryMemberName: resolvedName,
        partnerMemberName: 'Partner',
        activeMemberId: 'mem_you',
        theme: localState.theme === 'dark' ? 'dark' : 'light',
        suggestionDismissed: Boolean(localState.suggestion?.dismissed),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(db);

      const mRef = doc(db, `workspaces/${uid}/members/mem_you`);
      batch.set(mRef, buildMemberDocPayload(uid, singleMember, 0, true));

      for (const item of localState.pantry) {
        const pRef = doc(db, `workspaces/${uid}/pantry/${sanitizeDocId(item.id)}`);
        batch.set(pRef, buildPantryDocPayload(uid, item, true));
      }

      for (const errand of localState.errands) {
        const eRef = doc(db, `workspaces/${uid}/errands/${sanitizeDocId(errand.id)}`);
        batch.set(eRef, buildErrandDocPayload(uid, errand, true));
      }

      await batch.commit();
      return;
    }

    // Backfill or migrate untouched default seed (Lukas & Mia) to a single member matching the user's name
    const membersSnap = await getDocs(
      query(collection(db, `workspaces/${uid}/members`), where('ownerUid', '==', uid))
    );
    if (membersSnap.empty) {
      const batch = writeBatch(db);
      const mRef = doc(db, `workspaces/${uid}/members/mem_you`);
      batch.set(mRef, buildMemberDocPayload(uid, singleMember, 0, true));
      await batch.commit();
    } else if (membersSnap.size === 2 && resolvedName !== 'Lukas') {
      const byId = new Map(membersSnap.docs.map((d) => [d.id, d]));
      const youDoc = byId.get('mem_you');
      const partnerDoc = byId.get('mem_partner');
      if (
        youDoc &&
        partnerDoc &&
        youDoc.data().name === 'Lukas' &&
        partnerDoc.data().name === 'Mia'
      ) {
        const batch = writeBatch(db);
        batch.update(youDoc.ref, {
          name: singleMember.name,
          initials: singleMember.initials,
          updatedAt: serverTimestamp(),
        });
        batch.delete(partnerDoc.ref);
        batch.update(wsRef, {
          primaryMemberName: resolvedName,
          partnerMemberName: 'Partner',
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${uid}`);
  }
}

export function subscribeToAccountWorkspace(
  uidRaw: string,
  callbacks: {
    onMeta: (meta: {
      primaryMemberName: string;
      partnerMemberName: string;
      activeMemberId: string;
      theme: 'light' | 'dark';
      suggestionDismissed: boolean;
    }) => void;
    onMembers: (members: HouseholdMember[]) => void;
    onPantry: (items: PantryItem[]) => void;
    onErrands: (items: ErrandItem[]) => void;
    onMessages: (messages: ChatMessage[]) => void;
    onFamilyMessages: (messages: FamilyChatMessage[]) => void;
    onError: (err: Error) => void;
  }
): Unsubscribe {
  const uid = sanitizeDocId(uidRaw);

  const unsubMeta = onSnapshot(
    doc(db, `workspaces/${uid}`),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      callbacks.onMeta({
        primaryMemberName: String(d.primaryMemberName || 'Lukas'),
        partnerMemberName: String(d.partnerMemberName || 'Mia'),
        activeMemberId: String(d.activeMemberId || 'mem_you'),
        theme: d.theme === 'dark' ? 'dark' : 'light',
        suggestionDismissed: Boolean(d.suggestionDismissed),
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `workspaces/${uid}`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const membersQuery = query(
    collection(db, `workspaces/${uid}/members`),
    where('ownerUid', '==', uid)
  );
  const unsubMembers = onSnapshot(
    membersQuery,
    (snap) => {
      const members: HouseholdMember[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: String(d.name || 'Member'),
            roleLabel: String(d.roleLabel || 'Household'),
            initials: String(d.initials || 'M'),
            avatarPreset: (d.avatarPreset || 'initials') as AvatarPresetId,
            avatarColor: (d.avatarColor || 'sky') as AvatarColorId,
            avatarPhotoUrl: d.avatarPhotoUrl ? String(d.avatarPhotoUrl) : undefined,
            orderIndex: typeof d.orderIndex === 'number' ? d.orderIndex : 0,
          };
        })
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
      callbacks.onMembers(members);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `workspaces/${uid}/members`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const pantryQuery = query(
    collection(db, `workspaces/${uid}/pantry`),
    where('ownerUid', '==', uid)
  );
  const unsubPantry = onSnapshot(
    pantryQuery,
    (snap) => {
      const items: PantryItem[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          name: String(d.name || ''),
          quantity: Number(d.quantity ?? 1),
          unit: String(d.unit ?? 'pcs'),
          category: d.category || 'Pantry',
          boughtAt: String(d.boughtAt || new Date().toISOString()),
          shelfLifeDays: Number(d.shelfLifeDays ?? 7),
          store: d.store ? String(d.store) : undefined,
          priceChf: typeof d.priceChf === 'number' ? d.priceChf : undefined,
          addedBy: String(d.addedBy || 'You'),
          lowThreshold:
            typeof d.lowThreshold === 'number' ? d.lowThreshold : undefined,
        };
      });
      callbacks.onPantry(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `workspaces/${uid}/pantry`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const errandsQuery = query(
    collection(db, `workspaces/${uid}/errands`),
    where('ownerUid', '==', uid)
  );
  const unsubErrands = onSnapshot(
    errandsQuery,
    (snap) => {
      const items: ErrandItem[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            title: String(d.title || ''),
            type: (d.type === 'errand' ? 'errand' : 'grocery') as ErrandItem['type'],
            place: String(d.place || 'Migros'),
            category: d.category || 'Other',
            quantity: typeof d.quantity === 'number' ? d.quantity : undefined,
            unit: d.unit ? String(d.unit) : undefined,
            priceChf: typeof d.priceChf === 'number' ? d.priceChf : undefined,
            timing: (d.timing || 'today') as ErrandItem['timing'],
            checked: Boolean(d.checked),
            addedBy: String(d.addedBy || 'You'),
            claimedBy: d.claimedBy ? String(d.claimedBy) : null,
            createdAt: String(d.createdAtIso || new Date().toISOString()),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callbacks.onErrands(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `workspaces/${uid}/errands`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const messagesQuery = query(
    collection(db, `workspaces/${uid}/messages`),
    where('ownerUid', '==', uid)
  );
  const unsubMessages = onSnapshot(
    messagesQuery,
    (snap) => {
      const msgs: ChatMessage[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            role: (d.role === 'assistant' ? 'assistant' : 'user') as ChatMessage['role'],
            text: String(d.text || ''),
            createdAtIso: String(d.createdAtIso || new Date().toISOString()),
          };
        })
        .sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));
      callbacks.onMessages(msgs);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `workspaces/${uid}/messages`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const familyQuery = query(
    collection(db, `workspaces/${uid}/familyMessages`),
    where('ownerUid', '==', uid)
  );
  const unsubFamily = onSnapshot(
    familyQuery,
    (snap) => {
      const msgs: FamilyChatMessage[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            senderMemberId: String(d.senderMemberId || 'mem_you'),
            senderName: String(d.senderName || 'Member'),
            senderInitials: String(d.senderInitials || 'M'),
            senderAvatarPreset: d.senderAvatarPreset ? String(d.senderAvatarPreset) : undefined,
            senderAvatarColor: d.senderAvatarColor ? String(d.senderAvatarColor) : undefined,
            senderAvatarPhotoUrl: d.senderAvatarPhotoUrl ? String(d.senderAvatarPhotoUrl) : undefined,
            text: String(d.text || ''),
            createdAtIso: String(d.createdAtIso || new Date().toISOString()),
          };
        })
        .sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));
      callbacks.onFamilyMessages(msgs);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `workspaces/${uid}/familyMessages`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  return () => {
    unsubMeta();
    unsubMembers();
    unsubPantry();
    unsubErrands();
    unsubMessages();
    unsubFamily();
  };
}

export async function syncWorkspaceMetaPatch(
  uidRaw: string,
  patch: Partial<{
    activeMemberId: string;
    theme: 'light' | 'dark';
    suggestionDismissed: boolean;
  }>
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const path = `workspaces/${uid}`;
  try {
    await updateDoc(doc(db, path), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createPantryDoc(uidRaw: string, item: PantryItem): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(item.id);
  const path = `workspaces/${uid}/pantry/${id}`;
  try {
    await setDoc(doc(db, path), buildPantryDocPayload(uid, item, true));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePantryQuantityDoc(
  uidRaw: string,
  itemId: string,
  quantity: number
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(itemId);
  const path = `workspaces/${uid}/pantry/${id}`;
  try {
    await updateDoc(doc(db, path), {
      quantity: Math.max(0.01, Math.min(100000, quantity)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deletePantryDoc(uidRaw: string, itemId: string): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(itemId);
  const path = `workspaces/${uid}/pantry/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createErrandDoc(uidRaw: string, item: ErrandItem): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(item.id);
  const path = `workspaces/${uid}/errands/${id}`;
  try {
    await setDoc(doc(db, path), buildErrandDocPayload(uid, item, true));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateErrandFieldDoc(
  uidRaw: string,
  errandId: string,
  patch: Partial<{ checked: boolean; claimedBy: string | null; timing: string; place: string }>
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(errandId);
  const path = `workspaces/${uid}/errands/${id}`;
  try {
    await updateDoc(doc(db, path), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteErrandDoc(uidRaw: string, errandId: string): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(errandId);
  const path = `workspaces/${uid}/errands/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function addChatMessageDoc(
  uidRaw: string,
  msg: ChatMessage
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(msg.id);
  const path = `workspaces/${uid}/messages/${id}`;
  try {
    await setDoc(doc(db, path), {
      ownerUid: uid,
      workspaceId: uid,
      role: msg.role,
      text: clampText(msg.text, 12000, '...'),
      createdAtIso: clampText(msg.createdAtIso, 40, new Date().toISOString()),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearChatMessagesDocs(uidRaw: string): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const colPath = `workspaces/${uid}/messages`;
  try {
    const snap = await getDocs(
      query(collection(db, colPath), where('ownerUid', '==', uid))
    );
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, colPath);
  }
}

export async function createMemberDoc(
  uidRaw: string,
  member: HouseholdMember,
  orderIndex: number
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(member.id);
  const path = `workspaces/${uid}/members/${id}`;
  try {
    await setDoc(doc(db, path), buildMemberDocPayload(uid, member, orderIndex, true));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateMemberDoc(
  uidRaw: string,
  member: HouseholdMember,
  orderIndex: number
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(member.id);
  const path = `workspaces/${uid}/members/${id}`;
  try {
    await updateDoc(doc(db, path), {
      name: clampText(member.name, 60, 'Member'),
      roleLabel: clampText(member.roleLabel, 40, 'Household'),
      initials: clampText(member.initials, 4, 'M'),
      avatarPreset: clampText(member.avatarPreset || 'initials', 32, 'initials'),
      avatarColor: clampText(member.avatarColor || 'sky', 32, 'sky'),
      avatarPhotoUrl:
        member.avatarPhotoUrl && member.avatarPhotoUrl.length <= 78000
          ? member.avatarPhotoUrl
          : '',
      orderIndex: Math.max(0, Math.min(1000, Math.round(orderIndex))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteMemberDoc(uidRaw: string, memberId: string): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(memberId);
  const path = `workspaces/${uid}/members/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function addFamilyMessageDoc(
  uidRaw: string,
  msg: FamilyChatMessage
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const id = sanitizeDocId(msg.id);
  const path = `workspaces/${uid}/familyMessages/${id}`;
  try {
    await setDoc(doc(db, path), {
      ownerUid: uid,
      workspaceId: uid,
      senderMemberId: sanitizeDocId(msg.senderMemberId),
      senderName: clampText(msg.senderName, 60, 'Member'),
      senderInitials: clampText(msg.senderInitials, 4, 'M'),
      senderAvatarPreset: clampText(msg.senderAvatarPreset || 'initials', 32, 'initials'),
      senderAvatarColor: clampText(msg.senderAvatarColor || 'sky', 32, 'sky'),
      senderAvatarPhotoUrl:
        msg.senderAvatarPhotoUrl && msg.senderAvatarPhotoUrl.length <= 78000
          ? msg.senderAvatarPhotoUrl
          : '',
      text: clampText(msg.text, 4000, '...'),
      createdAtIso: clampText(msg.createdAtIso, 40, new Date().toISOString()),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearFamilyMessagesDocs(uidRaw: string): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const colPath = `workspaces/${uid}/familyMessages`;
  try {
    const snap = await getDocs(
      query(collection(db, colPath), where('ownerUid', '==', uid))
    );
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, colPath);
  }
}

export async function resetCloudWorkspaceToSeed(uidRaw: string): Promise<BobWorkspaceState> {
  const uid = sanitizeDocId(uidRaw);
  const seed = createSeedState();
  try {
    const [pantrySnap, errandsSnap, membersSnap] = await Promise.all([
      getDocs(query(collection(db, `workspaces/${uid}/pantry`), where('ownerUid', '==', uid))),
      getDocs(query(collection(db, `workspaces/${uid}/errands`), where('ownerUid', '==', uid))),
      getDocs(query(collection(db, `workspaces/${uid}/members`), where('ownerUid', '==', uid))),
    ]);

    const batch = writeBatch(db);
    pantrySnap.docs.forEach((d) => batch.delete(d.ref));
    errandsSnap.docs.forEach((d) => batch.delete(d.ref));
    membersSnap.docs.forEach((d) => batch.delete(d.ref));

    seed.members.forEach((m, idx) => {
      batch.set(
        doc(db, `workspaces/${uid}/members/${sanitizeDocId(m.id)}`),
        buildMemberDocPayload(uid, m, idx, true)
      );
    });
    for (const p of seed.pantry) {
      batch.set(
        doc(db, `workspaces/${uid}/pantry/${sanitizeDocId(p.id)}`),
        buildPantryDocPayload(uid, p, true)
      );
    }
    for (const e of seed.errands) {
      batch.set(
        doc(db, `workspaces/${uid}/errands/${sanitizeDocId(e.id)}`),
        buildErrandDocPayload(uid, e, true)
      );
    }
    batch.update(doc(db, `workspaces/${uid}`), {
      activeMemberId: 'mem_you',
      suggestionDismissed: false,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return {
      ...seed,
      tripPlan: buildLocalTripPlan(seed.errands, seed.pantry),
      suggestion: deriveGentleSuggestion(seed.pantry, seed.errands),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${uid}`);
  }
}
