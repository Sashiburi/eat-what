import { Alert, App as AntdApp, Button, Input, Radio, Rate } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import type { Order, Satiety } from '@/api/types';
import { useSaveReview } from './api';

const SATIETY_OPTIONS: Array<{ value: Satiety; label: string }> = [
  { value: 'INSUFFICIENT', label: '没吃饱' },
  { value: 'JUST_RIGHT', label: '刚刚好' },
  { value: 'TOO_FULL', label: '太饱了' },
];

/** 评价可编辑窗口（spec.md §8.6）：首次提交后 24 小时内可修改。 */
const REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface ReviewSectionProps {
  familyId: string;
  order: Order;
  /** 当前登录成员 id（仅本人可评价） */
  viewerId: string;
}

/**
 * 用餐评价（spec.md §8.6）：
 * - 仅点餐人本人、订单未取消、`mealResult = EATEN` 时可提交；
 * - 首次提交后 24 小时内可修改，超窗口只读；
 * - 未记录用餐结果时不给表单，只说明前置条件。
 */
export function ReviewSection({ familyId, order, viewerId }: ReviewSectionProps) {
  const { message } = AntdApp.useApp();
  const saveReview = useSaveReview(familyId, order.id);
  const review = order.review;
  const isOwner = order.memberId === viewerId;

  const [tasteScore, setTasteScore] = useState(review?.tasteScore ?? 0);
  const [satiety, setSatiety] = useState<Satiety>(review?.satiety ?? 'JUST_RIGHT');
  const [eatAgain, setEatAgain] = useState(review?.eatAgain ?? true);
  const [comment, setComment] = useState(review?.comment ?? '');

  const windowOpen = !review || Date.now() - Date.parse(review.createdAt) <= REVIEW_WINDOW_MS;
  const canEdit =
    isOwner && order.status === 'PLACED' && order.mealResult === 'EATEN' && windowOpen;

  const handleSubmit = () => {
    if (tasteScore < 1) {
      message.warning('请先给口味打分');
      return;
    }
    saveReview.mutate(
      { tasteScore, satiety, eatAgain, comment },
      {
        onSuccess: () => message.success(review ? '评价已更新' : '评价已提交'),
        onError: (error) => message.error(errorMessage(error)),
      },
    );
  };

  return (
    <section aria-label="用餐评价" className="rounded-lg border border-line bg-surface p-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium">用餐评价</h3>
        {review ? (
          <span className="text-xs text-ink-muted">
            {dayjs(review.updatedAt).format('M/D HH:mm')} {review.updatedAt === review.createdAt ? '提交' : '更新'}
          </span>
        ) : null}
      </div>

      {order.mealResult !== 'EATEN' ? (
        <p className="mt-2 text-xs text-ink-muted">
          {isOwner
            ? '管理员记录本餐「已用餐」后，就可以来评价了。'
            : '本餐尚未记录用餐结果。'}
        </p>
      ) : !isOwner ? (
        <p className="mt-2 text-xs text-ink-muted">只有点餐人可以评价。</p>
      ) : canEdit ? (
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="text-sm text-ink-muted">口味</span>
            <Rate value={tasteScore} onChange={setTasteScore} aria-label="口味评分" />
          </div>

          <div className="flex items-center gap-3">
            <span className="shrink-0 text-sm text-ink-muted">饱腹感</span>
            <Radio.Group
              value={satiety}
              onChange={(event) => setSatiety(event.target.value as Satiety)}
              options={SATIETY_OPTIONS}
              optionType="button"
              size="small"
            />
          </div>

          <div className="flex items-center gap-3">
            <span className="shrink-0 text-sm text-ink-muted">还想再吃</span>
            <Radio.Group
              value={eatAgain}
              onChange={(event) => setEatAgain(event.target.value as boolean)}
              options={[
                { value: true, label: '想' },
                { value: false, label: '不想' },
              ]}
              optionType="button"
              size="small"
            />
          </div>

          <Input.TextArea
            value={comment}
            maxLength={100}
            showCount
            autoSize={{ minRows: 2, maxRows: 3 }}
            placeholder="说点什么（选填）"
            aria-label="评价内容"
            onChange={(event) => setComment(event.target.value)}
          />

          <Button
            type="primary"
            loading={saveReview.isPending}
            disabled={tasteScore < 1}
            onClick={handleSubmit}
          >
            {review ? '更新评价' : '提交评价'}
          </Button>

          {review && windowOpen ? (
            <p className="text-xs text-ink-muted">
              提交后 24 小时内可修改，截止 {dayjs(Date.parse(review.createdAt) + REVIEW_WINDOW_MS).format('M 月 D 日 HH:mm')}。
            </p>
          ) : null}

          {saveReview.isError ? (
            <Alert type="error" showIcon message={errorMessage(saveReview.error)} />
          ) : null}
        </div>
      ) : review ? (
        <div className="mt-3 flex flex-col gap-2 text-sm">
          <div className="flex items-center gap-3">
            <span className="text-ink-muted">口味</span>
            <Rate disabled value={review.tasteScore} aria-label="口味评分" />
          </div>
          <p className="text-ink-muted">
            饱腹感：{SATIETY_OPTIONS.find((option) => option.value === review.satiety)?.label}
          </p>
          <p className="text-ink-muted">还想再吃：{review.eatAgain ? '想' : '不想'}</p>
          {review.comment ? <p>{review.comment}</p> : null}
          <p className="text-xs text-ink-muted">评价提交已超过 24 小时，不能再修改。</p>
        </div>
      ) : (
        <p className="mt-2 text-xs text-ink-muted">还没有评价。</p>
      )}
    </section>
  );
}
