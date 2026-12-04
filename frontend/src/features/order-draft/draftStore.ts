import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { MealType } from '@/api/types';

/** 草稿中的一道菜：数量与选项在确认抽屉中调整（对应后端 orderItemSchema）。 */
export interface DraftItem {
  dishId: string;
  /** 1-5 */
  quantity: number;
  selectedOptionIds: string[];
}

export interface OrderDraft {
  items: DraftItem[];
  note: string;
  updatedAt: string;
}

interface DraftStore {
  drafts: Record<string, OrderDraft>;
  toggleDish: (key: string, dishId: string) => void;
  removeDish: (key: string, dishId: string) => void;
  setQuantity: (key: string, dishId: string, quantity: number) => void;
  toggleOption: (key: string, dishId: string, optionId: string) => void;
  setNote: (key: string, note: string) => void;
  /** 用已有订单预填草稿（修改订单入口） */
  replaceItems: (key: string, items: DraftItem[]) => void;
  clearDraft: (key: string) => void;
}

/** 草稿存储键后缀（与 session.ts 的清理前缀一致，退出登录时一并清除）。 */
export const DRAFT_STORAGE_KEY = 'eatwhat:order-drafts';

/** 数量范围与后端 orderItemSchema 一致（1-5）。 */
const MIN_QUANTITY = 1;
const MAX_QUANTITY = 5;

function clampQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) return MIN_QUANTITY;
  return Math.min(MAX_QUANTITY, Math.max(MIN_QUANTITY, Math.round(quantity)));
}

/** 草稿按 familyId + 订单日 + 餐次 隔离（spec.md §11）。 */
export function draftKey(familyId: string, orderDate: string, mealType: MealType): string {
  return `${familyId}|${orderDate}|${mealType}`;
}

/** selector 需返回稳定引用，避免每次渲染都判定为「变化」而重渲染。 */
const EMPTY_DRAFT: OrderDraft = { items: [], note: '', updatedAt: '' };

const emptyDraft = (): OrderDraft => ({ items: [], note: '', updatedAt: '' });

/** 对草稿内的 items 做局部更新，保持不可变引用与 updatedAt。 */
function updateDraft(
  drafts: Record<string, OrderDraft>,
  key: string,
  updater: (draft: OrderDraft) => OrderDraft,
): Record<string, OrderDraft> {
  const current = drafts[key] ?? emptyDraft();
  return { ...drafts, [key]: { ...updater(current), updatedAt: new Date().toISOString() } };
}

/**
 * 点菜草稿（Zustand + sessionStorage，spec.md §11）：
 * - 键为 familyId|orderDate|mealType，切换日期/餐次互不影响；
 * - 只保存选择（菜品/数量/选项）与备注，不保存任何服务端数据；
 * - 退出登录由 clearSessionState() 一并清理。
 */
export const useDraftStore = create<DraftStore>()(
  persist(
    (set) => ({
      drafts: {},

      toggleDish: (key, dishId) =>
        set((state) => ({
          drafts: updateDraft(state.drafts, key, (draft) => {
            const exists = draft.items.some((item) => item.dishId === dishId);
            return {
              ...draft,
              items: exists
                ? draft.items.filter((item) => item.dishId !== dishId)
                : [...draft.items, { dishId, quantity: 1, selectedOptionIds: [] }],
            };
          }),
        })),

      removeDish: (key, dishId) =>
        set((state) => ({
          drafts: updateDraft(state.drafts, key, (draft) => ({
            ...draft,
            items: draft.items.filter((item) => item.dishId !== dishId),
          })),
        })),

      setQuantity: (key, dishId, quantity) =>
        set((state) => ({
          drafts: updateDraft(state.drafts, key, (draft) => ({
            ...draft,
            items: draft.items.map((item) =>
              item.dishId === dishId ? { ...item, quantity: clampQuantity(quantity) } : item,
            ),
          })),
        })),

      toggleOption: (key, dishId, optionId) =>
        set((state) => ({
          drafts: updateDraft(state.drafts, key, (draft) => ({
            ...draft,
            items: draft.items.map((item) =>
              item.dishId === dishId
                ? {
                    ...item,
                    selectedOptionIds: item.selectedOptionIds.includes(optionId)
                      ? item.selectedOptionIds.filter((id) => id !== optionId)
                      : [...item.selectedOptionIds, optionId],
                  }
                : item,
            ),
          })),
        })),

      setNote: (key, note) =>
        set((state) => ({
          drafts: updateDraft(state.drafts, key, (draft) => ({ ...draft, note })),
        })),

      replaceItems: (key, items) =>
        set((state) => ({
          drafts: updateDraft(state.drafts, key, (draft) => ({
            ...draft,
            items: items.map((item) => ({ ...item, quantity: clampQuantity(item.quantity) })),
          })),
        })),

      clearDraft: (key) =>
        set((state) => {
          const next = { ...state.drafts };
          delete next[key];
          return { drafts: next };
        }),
    }),
    {
      name: DRAFT_STORAGE_KEY,
      storage: createJSONStorage(() => window.sessionStorage),
    },
  ),
);

/** 组件内读取单个草稿（无则返回共享空草稿，引用稳定，不写库）。 */
export function useDraft(key: string): OrderDraft {
  return useDraftStore((state) => state.drafts[key] ?? EMPTY_DRAFT);
}
