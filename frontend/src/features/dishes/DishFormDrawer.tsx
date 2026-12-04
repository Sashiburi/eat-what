import {
  Alert,
  App as AntdApp,
  Button,
  Checkbox,
  Drawer,
  Input,
  InputNumber,
  Select,
  Switch,
} from 'antd';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isApiError } from '@/api/client';
import { errorMessage } from '@/api/errorMessages';
import type { Dish, DishCreateInput, DishOption, DishType, MealType } from '@/api/types';
import { MEAL_OPTIONS } from '@/components/shared/meal';
import { TagListInput } from '@/components/shared/TagListInput';
import { ImagePicker } from '@/features/dishImages/ImagePicker';
import { useCreateDish, useCreateDishType, useUpdateDish } from '@/features/manage/api';

interface DishFormState {
  name: string;
  imageId: string | null;
  description: string;
  ingredients: string[];
  tasteTags: string[];
  nutritionTags: string[];
  applicableMeals: MealType[];
  dishTypeIds: string[];
  options: DishOption[];
  prepMinutes: number | null;
  displayOrder: number;
  recommended: boolean;
  adminNote: string;
}

const emptyForm = (): DishFormState => ({
  name: '',
  imageId: null,
  description: '',
  ingredients: [],
  tasteTags: [],
  nutritionTags: [],
  applicableMeals: [],
  dishTypeIds: [],
  options: [],
  prepMinutes: null,
  displayOrder: 0,
  recommended: false,
  adminNote: '',
});

function fromDish(dish: Dish): DishFormState {
  return {
    name: dish.name,
    imageId: dish.imageId,
    description: dish.description,
    ingredients: dish.ingredients,
    tasteTags: dish.tasteTags,
    nutritionTags: dish.nutritionTags,
    applicableMeals: dish.applicableMeals,
    dishTypeIds: dish.dishTypes?.map((type) => type.id) ?? dish.dishTypeIds,
    options: dish.options,
    prepMinutes: dish.prepMinutes,
    displayOrder: dish.displayOrder,
    recommended: dish.recommended,
    adminNote: dish.adminNote,
  };
}

export interface DishFormDrawerProps {
  open: boolean;
  familyId: string;
  /** 编辑时传入菜品；新建为 null */
  dish: Dish | null;
  dishTypes: DishType[];
  onClose: () => void;
  /** 提交成功：父级关闭抽屉并刷新列表 */
  onSubmitted: (dish: Dish) => void;
  /** 版本冲突：父级刷新基线（保留抽屉与输入） */
  onStaleConflict: () => void;
}

/** 菜品表单抽屉（plan.md Phase 5）：
 * 餐次必选多选、类型多选（可现场新建）、图片来自图片库或新上传；
 * 所有更新携带 version，409 时保留输入并由父级刷新基线。
 */
export function DishFormDrawer({
  open,
  familyId,
  dish,
  dishTypes,
  onClose,
  onSubmitted,
  onStaleConflict,
}: DishFormDrawerProps) {
  const { message } = AntdApp.useApp();
  const [state, setState] = useState<DishFormState>(emptyForm);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [newTypeName, setNewTypeName] = useState('');

  const createDish = useCreateDish(familyId);
  const updateDish = useUpdateDish(familyId, dish?.id ?? '');
  const createDishType = useCreateDishType(familyId);

  useEffect(() => {
    if (!open) return;
    setState(dish ? fromDish(dish) : emptyForm());
    setSubmitError(null);
    setNewTypeName('');
  }, [open, dish]);

  const submitting = createDish.isPending || updateDish.isPending;
  const nameInvalid = state.name.trim().length === 0;
  const mealsInvalid = state.applicableMeals.length === 0;
  const typesInvalid = state.dishTypeIds.length === 0;
  const canSubmit = !submitting && !nameInvalid && !mealsInvalid && !typesInvalid;

  const patch = (partial: Partial<DishFormState>) =>
    setState((prev) => ({ ...prev, ...partial }));

  const handleCreateType = () => {
    const name = newTypeName.trim();
    if (!name) return;
    createDishType.mutate(
      { name },
      {
        onSuccess: (created) => {
          patch({ dishTypeIds: [...state.dishTypeIds, created.id] });
          setNewTypeName('');
          message.success(`已新建类型「${created.name}」`);
        },
        onError: (error) => message.error(errorMessage(error)),
      },
    );
  };

  const handleSubmit = () => {
    setSubmitError(null);
    const input: DishCreateInput = {
      name: state.name.trim(),
      imageId: state.imageId,
      description: state.description.trim(),
      ingredients: state.ingredients,
      tasteTags: state.tasteTags,
      nutritionTags: state.nutritionTags,
      applicableMeals: state.applicableMeals,
      dishTypeIds: state.dishTypeIds,
      options: state.options
        .filter((option) => option.name.trim().length > 0)
        .map((option) => ({ ...option, name: option.name.trim() })),
      prepMinutes: state.prepMinutes,
      displayOrder: state.displayOrder,
      recommended: state.recommended,
      adminNote: state.adminNote.trim(),
    };

    if (dish) {
      updateDish.mutate(
        { ...input, version: dish.version },
        {
          onSuccess: (updated) => {
            message.success('菜品已更新');
            onSubmitted(updated);
          },
          onError: (error) => {
            setSubmitError(error);
            if (isApiError(error, 'RESOURCE_VERSION_CONFLICT')) onStaleConflict();
          },
        },
      );
      return;
    }

    createDish.mutate(input, {
      onSuccess: (created) => {
        message.success('菜品已创建');
        onSubmitted(created);
      },
      onError: (error) => setSubmitError(error),
    });
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="right"
      width="min(520px, 100vw)"
      title={dish ? '编辑菜品' : '新建菜品'}
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-ink-muted">
            {nameInvalid
              ? '请填写菜品名称'
              : mealsInvalid
                ? '至少选择一个适用餐次'
                : typesInvalid
                  ? '至少选择一个菜品类型'
                  : ''}
          </span>
          <div className="flex gap-2">
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" loading={submitting} disabled={!canSubmit} onClick={handleSubmit}>
              {dish ? '保存修改' : '创建菜品'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {submitError ? <Alert type="error" showIcon message={errorMessage(submitError)} /> : null}

        <label className="flex flex-col gap-2">
          <span className="text-sm text-ink-muted">菜品名称（必填，≤50 字）</span>
          <Input
            value={state.name}
            maxLength={50}
            showCount
            aria-label="菜品名称"
            placeholder="例如：香煎三文鱼"
            onChange={(event) => patch({ name: event.target.value })}
          />
        </label>

        <div className="flex flex-col gap-2">
          <span className="text-sm text-ink-muted">菜品图片</span>
          <ImagePicker
            familyId={familyId}
            value={state.imageId}
            previewUrl={dish?.imageUrl ?? null}
            onChange={(imageId) => patch({ imageId })}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm text-ink-muted">适用餐次（必选，至少一个）</span>
          <Checkbox.Group
            value={state.applicableMeals}
            options={MEAL_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
            onChange={(values) => patch({ applicableMeals: values as MealType[] })}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm text-ink-muted">菜品类型（必选，至少一个）</span>
          <Select
            mode="multiple"
            value={state.dishTypeIds}
            placeholder="选择菜品类型"
            aria-label="菜品类型"
            options={dishTypes
              .filter((type) => type.status === 'ACTIVE' || state.dishTypeIds.includes(type.id))
              .map((type) => ({ value: type.id, label: type.name }))}
            onChange={(value) => patch({ dishTypeIds: value })}
          />
          <div className="flex gap-2">
            <Input
              size="small"
              value={newTypeName}
              maxLength={20}
              placeholder="现场新建类型"
              aria-label="新建类型名称"
              onChange={(event) => setNewTypeName(event.target.value)}
              onPressEnter={handleCreateType}
            />
            <Button
              size="small"
              loading={createDishType.isPending}
              disabled={newTypeName.trim().length === 0}
              onClick={handleCreateType}
            >
              新建
            </Button>
          </div>
        </div>

        <label className="flex flex-col gap-2">
          <span className="text-sm text-ink-muted">说明（≤200 字）</span>
          <Input.TextArea
            value={state.description}
            maxLength={200}
            autoSize={{ minRows: 2, maxRows: 3 }}
            aria-label="菜品说明"
            onChange={(event) => patch({ description: event.target.value })}
          />
        </label>

        <TagListInput
          label="食材"
          values={state.ingredients}
          onChange={(ingredients) => patch({ ingredients })}
        />
        <TagListInput
          label="口味标签"
          values={state.tasteTags}
          onChange={(tasteTags) => patch({ tasteTags })}
        />
        <TagListInput
          label="营养标签"
          values={state.nutritionTags}
          onChange={(nutritionTags) => patch({ nutritionTags })}
        />

        <div className="flex flex-col gap-2">
          <span className="text-sm text-ink-muted">加减料选项（选填）</span>
          {state.options.map((option, index) => (
            <div key={option.id} className="flex items-center gap-2">
              <Input
                size="small"
                value={option.name}
                maxLength={30}
                aria-label={`选项${index + 1}名称`}
                placeholder="例如：柠檬"
                onChange={(event) =>
                  patch({
                    options: state.options.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, name: event.target.value } : item,
                    ),
                  })
                }
              />
              <Select
                size="small"
                value={option.type}
                className="w-24"
                aria-label={`选项${index + 1}类型`}
                options={[
                  { value: 'ADD', label: '加料' },
                  { value: 'REMOVE', label: '去料' },
                ]}
                onChange={(value) =>
                  patch({
                    options: state.options.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, type: value } : item,
                    ),
                  })
                }
              />
              <Button
                size="small"
                type="text"
                icon={<Trash2 size={16} />}
                aria-label={`删除选项${index + 1}`}
                onClick={() =>
                  patch({ options: state.options.filter((_, itemIndex) => itemIndex !== index) })
                }
              />
            </div>
          ))}
          <Button
            size="small"
            icon={<Plus size={16} />}
            disabled={state.options.length >= 20}
            onClick={() =>
              patch({
                options: [
                  ...state.options,
                  { id: `opt-${Math.random().toString(36).slice(2, 10)}`, name: '', type: 'ADD' },
                ],
              })
            }
          >
            添加选项
          </Button>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex flex-1 flex-col gap-2">
            <span className="text-sm text-ink-muted">预计耗时（分钟，选填）</span>
            <InputNumber
              min={1}
              max={600}
              value={state.prepMinutes}
              aria-label="预计耗时"
              onChange={(value) => patch({ prepMinutes: value ?? null })}
            />
          </label>
          <label className="flex flex-1 flex-col gap-2">
            <span className="text-sm text-ink-muted">排序值（越小越靠前）</span>
            <InputNumber
              min={0}
              value={state.displayOrder}
              aria-label="排序值"
              onChange={(value) => patch({ displayOrder: value ?? 0 })}
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-ink-muted">推荐菜品（列表靠前并带标记）</span>
          <Switch
            checked={state.recommended}
            aria-label="推荐菜品"
            onChange={(recommended) => patch({ recommended })}
          />
        </div>

        <label className="flex flex-col gap-2">
          <span className="text-sm text-ink-muted">管理员备注（≤200 字，仅管理端可见）</span>
          <Input.TextArea
            value={state.adminNote}
            maxLength={200}
            autoSize={{ minRows: 2, maxRows: 3 }}
            aria-label="管理员备注"
            onChange={(event) => patch({ adminNote: event.target.value })}
          />
        </label>
      </div>
    </Drawer>
  );
}
