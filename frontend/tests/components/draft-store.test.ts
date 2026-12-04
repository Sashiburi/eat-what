import { beforeEach, describe, expect, it } from 'vitest';
import { DRAFT_STORAGE_KEY, draftKey, useDraftStore } from '@/features/order-draft/draftStore';

const KEY_LUNCH = draftKey('fam-1', '2026-10-08', 'lunch');
const KEY_DINNER = draftKey('fam-1', '2026-10-08', 'dinner');
const KEY_NEXT_DAY = draftKey('fam-1', '2026-10-09', 'lunch');

function draftOf(key: string) {
  return useDraftStore.getState().drafts[key];
}

describe('点菜草稿 store', () => {
  beforeEach(() => {
    useDraftStore.setState({ drafts: {} });
    window.sessionStorage.clear();
  });

  it('按 familyId|日期|餐次 隔离草稿', () => {
    const store = useDraftStore.getState();
    store.toggleDish(KEY_LUNCH, 'dish-1');
    store.toggleDish(KEY_DINNER, 'dish-2');

    expect(draftOf(KEY_LUNCH)?.items.map((item) => item.dishId)).toEqual(['dish-1']);
    expect(draftOf(KEY_DINNER)?.items.map((item) => item.dishId)).toEqual(['dish-2']);
    expect(draftOf(KEY_NEXT_DAY)).toBeUndefined();
  });

  it('新选菜品默认数量为 1 且没有选项', () => {
    useDraftStore.getState().toggleDish(KEY_LUNCH, 'dish-1');
    expect(draftOf(KEY_LUNCH)?.items[0]).toMatchObject({ quantity: 1, selectedOptionIds: [] });
  });

  it('再次点击同一菜品视为取消选择', () => {
    const store = useDraftStore.getState();
    store.toggleDish(KEY_LUNCH, 'dish-1');
    store.toggleDish(KEY_LUNCH, 'dish-1');
    expect(draftOf(KEY_LUNCH)?.items).toEqual([]);
  });

  it('数量被限制在 1-5（与后端 orderItemSchema 一致）', () => {
    const store = useDraftStore.getState();
    store.toggleDish(KEY_LUNCH, 'dish-1');

    store.setQuantity(KEY_LUNCH, 'dish-1', 9);
    expect(draftOf(KEY_LUNCH)?.items[0]?.quantity).toBe(5);

    store.setQuantity(KEY_LUNCH, 'dish-1', 0);
    expect(draftOf(KEY_LUNCH)?.items[0]?.quantity).toBe(1);

    store.setQuantity(KEY_LUNCH, 'dish-1', 3);
    expect(draftOf(KEY_LUNCH)?.items[0]?.quantity).toBe(3);
  });

  it('选项可勾选与取消，且只影响目标菜品', () => {
    const store = useDraftStore.getState();
    store.toggleDish(KEY_LUNCH, 'dish-1');
    store.toggleDish(KEY_LUNCH, 'dish-2');

    store.toggleOption(KEY_LUNCH, 'dish-1', 'opt-1');
    store.toggleOption(KEY_LUNCH, 'dish-1', 'opt-2');
    store.toggleOption(KEY_LUNCH, 'dish-1', 'opt-1');

    const items = draftOf(KEY_LUNCH)?.items ?? [];
    expect(items.find((item) => item.dishId === 'dish-1')?.selectedOptionIds).toEqual(['opt-2']);
    expect(items.find((item) => item.dishId === 'dish-2')?.selectedOptionIds).toEqual([]);
  });

  it('备注按草稿键保存，互不影响', () => {
    const store = useDraftStore.getState();
    store.setNote(KEY_LUNCH, '少油');
    store.setNote(KEY_DINNER, '多放辣');

    expect(draftOf(KEY_LUNCH)?.note).toBe('少油');
    expect(draftOf(KEY_DINNER)?.note).toBe('多放辣');
  });

  it('replaceItems 用于修改订单预填，并归一化数量', () => {
    useDraftStore.getState().replaceItems(KEY_LUNCH, [
      { dishId: 'dish-1', quantity: 99, selectedOptionIds: ['opt-1'] },
      { dishId: 'dish-2', quantity: 2, selectedOptionIds: [] },
    ]);
    const items = draftOf(KEY_LUNCH)?.items ?? [];
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ dishId: 'dish-1', quantity: 5, selectedOptionIds: ['opt-1'] });
  });

  it('removeDish 与 clearDraft 只影响目标内容', () => {
    const store = useDraftStore.getState();
    store.toggleDish(KEY_LUNCH, 'dish-1');
    store.toggleDish(KEY_LUNCH, 'dish-2');
    store.toggleDish(KEY_DINNER, 'dish-3');

    store.removeDish(KEY_LUNCH, 'dish-1');
    expect(draftOf(KEY_LUNCH)?.items.map((item) => item.dishId)).toEqual(['dish-2']);

    store.clearDraft(KEY_LUNCH);
    expect(draftOf(KEY_LUNCH)).toBeUndefined();
    expect(draftOf(KEY_DINNER)?.items).toHaveLength(1);
  });

  it('持久化到 sessionStorage（供刷新恢复），键名带 eatwhat: 前缀', () => {
    useDraftStore.getState().toggleDish(KEY_LUNCH, 'dish-1');
    const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
    expect(DRAFT_STORAGE_KEY.startsWith('eatwhat:')).toBe(true);
    expect(raw).toContain('dish-1');
  });
});
