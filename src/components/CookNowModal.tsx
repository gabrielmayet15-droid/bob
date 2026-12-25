import React, { useEffect, useState } from 'react';
import {
  Check,
  ChefHat,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import type { AisleCategory, CookRecipe, PantryItem } from '../types/bob';
import { fetchCookNowRecipes } from '../services/bobAi';

interface CookNowModalProps {
  open: boolean;
  pantry: PantryItem[];
  onClose: () => void;
  onCookRecipe: (recipe: CookRecipe) => void;
  onAddMissingToErrands: (
    items: Array<{
      name: string;
      place: string;
      category: AisleCategory;
      priceChf?: number;
    }>
  ) => void;
}

const RECIPE_HEADER_GRADIENTS = [
  'from-emerald-500/10 via-teal-500/5 to-transparent',
  'from-amber-500/10 via-orange-500/5 to-transparent',
  'from-sky-500/10 via-indigo-500/5 to-transparent',
];

export const CookNowModal: React.FC<CookNowModalProps> = ({
  open,
  pantry,
  onClose,
  onCookRecipe,
  onAddMissingToErrands,
}) => {
  const [recipes, setRecipes] = useState<CookRecipe[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmCookId, setConfirmCookId] = useState<string | null>(null);
  const [addedMissingIds, setAddedMissingIds] = useState<Set<string>>(new Set());

  const loadMeals = async () => {
    if (pantry.length === 0) return;
    setIsLoading(true);
    setError(null);
    try {
      const result = await fetchCookNowRecipes(pantry);
      setRecipes(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load meal ideas.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (open && recipes.length === 0 && !isLoading) {
      void loadMeals();
    }
    if (!open) {
      setConfirmCookId(null);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cook Now meal ideas"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#F4F7FA] dark:bg-[#0F1317] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
        <div className="sm:hidden pt-3 pb-1 flex justify-center bg-white dark:bg-[#171C22]">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-3.5 bg-white dark:bg-[#171C22] border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center">
              <ChefHat className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Cook Now · 3 Pantry-First Ideas
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void loadMeals()}
              disabled={isLoading}
              aria-label="Refresh meal ideas"
              className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Cook Now"
              className="min-h-[44px] min-w-[44px] -mr-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isLoading ? (
            <div className="py-12 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin mx-auto text-orange-500" />
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Bob is checking expiring items and crafting 3 recipes…
              </p>
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-white dark:bg-[#171C22] border border-rose-200 dark:border-rose-900 p-5 text-center space-y-3">
              <p className="text-sm text-rose-700 dark:text-rose-400">{error}</p>
              <button
                type="button"
                onClick={() => void loadMeals()}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium cursor-pointer"
              >
                Try again
              </button>
            </div>
          ) : recipes.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500">
              No meal suggestions yet. Add items to your pantry first.
            </div>
          ) : (
            recipes.map((recipe, rIdx) => {
              const isConfirming = confirmCookId === recipe.id;
              const missingAdded = addedMissingIds.has(recipe.id);
              const grad =
                RECIPE_HEADER_GRADIENTS[rIdx % RECIPE_HEADER_GRADIENTS.length];

              return (
                <article
                  key={recipe.id}
                  className={`rounded-2xl bg-white dark:bg-[#171C22] bg-gradient-to-br ${grad} border border-slate-200/90 dark:border-slate-800 p-5 space-y-4 shadow-xs`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {recipe.title}
                      </h3>
                      <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        {recipe.whyNow}
                      </p>
                    </div>
                    <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums inline-flex items-center gap-1 shrink-0 mt-1">
                      <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      {recipe.timeMinutes} min
                    </span>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                      Ingredients
                    </p>
                    <ul className="space-y-1.5 text-sm">
                      {recipe.ingredients.map((ing, idx) => (
                        <li
                          key={`${recipe.id}_ing_${idx}`}
                          className="flex items-baseline justify-between gap-2 text-slate-800 dark:text-slate-200"
                        >
                          <span>
                            {ing.name}{' '}
                            <span className="text-slate-500 dark:text-slate-400">
                              ({ing.amount})
                            </span>
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                            {ing.isStaple
                              ? 'Kitchen staple'
                              : ing.expiryNote || (ing.inPantry ? 'In pantry' : 'Optional')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                      Steps
                    </p>
                    <ol className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                      {recipe.steps.map((step, idx) => (
                        <li key={`${recipe.id}_step_${idx}`} className="flex gap-2">
                          <span className="font-mono text-xs text-indigo-500 dark:text-indigo-400 tabular-nums mt-0.5">
                            0{idx + 1}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div className="pt-2 flex flex-wrap items-center gap-2.5">
                    {!isConfirming ? (
                      <button
                        type="button"
                        onClick={() => setConfirmCookId(recipe.id)}
                        className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>Cook this</span>
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onCookRecipe(recipe);
                            setConfirmCookId(null);
                            onClose();
                          }}
                          className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                        >
                          Confirm & update pantry
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCookId(null)}
                          className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {recipe.missingOptionalItems.length > 0 ? (
                      <button
                        type="button"
                        disabled={missingAdded}
                        onClick={() => {
                          onAddMissingToErrands(recipe.missingOptionalItems);
                          setAddedMissingIds((prev) => new Set(prev).add(recipe.id));
                        }}
                        className="min-h-[44px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>
                          {missingAdded
                            ? 'Added missing to Errands'
                            : `Add ${recipe.missingOptionalItems.length} missing to errands`}
                        </span>
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
