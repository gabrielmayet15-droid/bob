export type AisleCategory =
  | 'Produce'
  | 'Bakery'
  | 'Meat & Fish'
  | 'Dairy'
  | 'Pantry'
  | 'Frozen'
  | 'Household'
  | 'Other';

export type ErrandType = 'grocery' | 'errand';
export type ErrandTiming = 'today' | 'this_week' | 'anytime';

export type AvatarPresetId =
  | 'initials'
  | 'smile'
  | 'sprout'
  | 'mountain'
  | 'coffee'
  | 'cat'
  | 'dog'
  | 'chef'
  | 'sun'
  | 'heart';

export type AvatarColorId =
  | 'emerald'
  | 'sky'
  | 'violet'
  | 'amber'
  | 'rose'
  | 'indigo'
  | 'teal'
  | 'orange';

export interface HouseholdMember {
  id: string;
  name: string;
  roleLabel: string;
  initials: string;
  avatarPreset?: AvatarPresetId;
  avatarColor?: AvatarColorId;
  avatarPhotoUrl?: string;
  passwordHash?: string;
  passwordSalt?: string;
  orderIndex?: number;
}

export interface PantryItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  category: AisleCategory;
  boughtAt: string; // ISO date string
  shelfLifeDays: number;
  store?: string;
  priceChf?: number;
  addedBy: string;
  lowThreshold?: number;
}

export interface ErrandItem {
  id: string;
  title: string;
  type: ErrandType;
  place: string;
  category: AisleCategory;
  quantity?: number;
  unit?: string;
  priceChf?: number;
  timing: ErrandTiming;
  checked: boolean;
  addedBy: string;
  claimedBy?: string | null;
  createdAt: string;
}

export interface BobSuggestion {
  id: string;
  message: string;
  detail: string;
  itemsToAdd: Array<{
    title: string;
    place: string;
    category: AisleCategory;
    priceChf?: number;
    quantity?: number;
    unit?: string;
  }>;
  dismissed?: boolean;
}

export interface TripStop {
  place: string;
  itemCount: number;
  reason: string;
}

export interface TripPlan {
  summary: string;
  estimatedMinutes: number;
  stops: TripStop[];
  batchNudge?: string;
  updatedAt: string;
  source: 'local' | 'gemini';
}

export interface CookRecipeIngredient {
  name: string;
  amount: string;
  isStaple: boolean;
  pantryItemId?: string;
  inPantry: boolean;
  expiryNote?: string;
}

export interface CookRecipe {
  id: string;
  title: string;
  timeMinutes: number;
  whyNow: string;
  ingredients: CookRecipeIngredient[];
  steps: string[];
  missingOptionalItems: Array<{
    name: string;
    place: string;
    category: AisleCategory;
    priceChf?: number;
  }>;
}

export type ParsedIntentKind = 'pantry_add' | 'grocery_need' | 'errand';

export interface ParsedReviewItem {
  id: string;
  kind: ParsedIntentKind;
  name: string;
  originalText?: string;
  quantity: number;
  unit: string;
  category: AisleCategory;
  place: string;
  priceChf?: number;
  timing: ErrandTiming;
  shelfLifeDays: number;
  confidenceScore?: number;
  ruleNotes?: string;
  confirmed: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAtIso: string;
}

export interface FamilyChatMessage {
  id: string;
  senderMemberId: string;
  senderName: string;
  senderInitials: string;
  senderAvatarPreset?: string;
  senderAvatarColor?: string;
  senderAvatarPhotoUrl?: string;
  text: string;
  createdAtIso: string;
}

export interface BobWorkspaceState {
  members: HouseholdMember[];
  activeMemberId: string;
  pantry: PantryItem[];
  errands: ErrandItem[];
  suggestion: BobSuggestion | null;
  tripPlan: TripPlan;
  theme: 'light' | 'dark';
  lastSyncedAt: string;
}
