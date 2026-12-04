import { Alert, App as AntdApp, Button, Input, Switch, TimePicker } from 'antd';
import { useEffect, useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import type { MealType } from '@/api/types';
import { ConfirmActionModal } from '@/components/shared/ConfirmActionModal';
import { ErrorState } from '@/components/shared/ErrorState';
import { MEAL_OPTIONS } from '@/components/shared/meal';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { useFamily } from '@/features/dashboard/api';
import {
  useReviewsSummary,
  useRotateInvite,
  useUpdateFamily,
  useUpdateMealSetting,
  useUpdateNotificationSettings,
} from './api';
import { MemberSettingsSection } from './MemberSettingsSection';

const NOTIFICATION_FIELDS: Array<{ key: 'dishPoolUpdates' | 'orderUpdates' | 'reminders'; label: string }> = [
  { key: 'dishPoolUpdates', label: '菜品池更新' },
  { key: 'orderUpdates', label: '订单变动' },
  { key: 'reminders', label: '用餐提醒' },
];

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {description ? <p className="mt-1 text-xs text-ink-muted">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * 家庭设置（spec.md §9.8 / plan.md Phase 6）：
 * 家庭名称、餐次提醒时间、通知开关、邀请码轮换（一次性展示）、成员权限与评价汇总。
 * 所有携带 version 的写操作在 409 时提示并刷新基线。
 */
export function FamilySettingsPage() {
  const { member } = useSession();
  const { message } = AntdApp.useApp();
  const familyId = member?.familyId ?? '';

  const familyQuery = useFamily(familyId);
  const updateFamily = useUpdateFamily(familyId);
  const updateMealSetting = useUpdateMealSetting(familyId);
  const updateNotificationSettings = useUpdateNotificationSettings(familyId);
  const rotateInvite = useRotateInvite(familyId);
  const summaryQuery = useReviewsSummary(familyId);

  const [familyName, setFamilyName] = useState('');
  const [rotateOpen, setRotateOpen] = useState(false);
  const [rotatedCode, setRotatedCode] = useState<string | null>(null);

  useEffect(() => {
    if (familyQuery.data) setFamilyName(familyQuery.data.name);
  }, [familyQuery.data]);

  if (familyQuery.isPending) {
    return <SplashScreen hint="正在加载家庭设置…" />;
  }

  if (familyQuery.isError) {
    return (
      <ErrorState
        title="家庭设置加载失败"
        error={familyQuery.error}
        onRetry={() => void familyQuery.refetch()}
      />
    );
  }

  const family = familyQuery.data;
  const nameDirty = familyName.trim() !== family.name && familyName.trim().length > 0;

  /** 通知开关保存在**成员自身**（GET /auth/me），不在家庭信息里（Phase 7 联调校正）。 */
  const notificationSettings = member?.notificationSettings ?? {
    dishPoolUpdates: true,
    orderUpdates: true,
    reminders: true,
  };

  /**
   * GET /family 的 mealSettings 是**数组**且只包含已存在的餐次，
   * 统一用 find 查找；缺失时由调用方兜底，避免直接读属性导致整页崩溃。
   */
  const findMealSetting = (mealType: MealType) =>
    family.mealSettings.find((item) => item.mealType === mealType);

  const addReminder = (mealType: MealType, time: string) => {
    const setting = findMealSetting(mealType);
    if (!setting) {
      message.error('该餐次尚未初始化，无法设置提醒');
      return;
    }
    if (setting.reminderTimes.includes(time) || setting.reminderTimes.length >= 5) return;
    updateMealSetting.mutate(
      {
        mealType,
        reminderTimes: [...setting.reminderTimes, time].sort(),
        version: setting.version,
      },
      {
        onSuccess: () => message.success('提醒时间已更新'),
        onError: (error) => message.error(errorMessage(error)),
      },
    );
  };

  const removeReminder = (mealType: MealType, time: string) => {
    const setting = findMealSetting(mealType);
    if (!setting) {
      message.error('该餐次尚未初始化，无法设置提醒');
      return;
    }
    updateMealSetting.mutate(
      {
        mealType,
        reminderTimes: setting.reminderTimes.filter((item) => item !== time),
        version: setting.version,
      },
      {
        onSuccess: () => message.success('提醒时间已更新'),
        onError: (error) => message.error(errorMessage(error)),
      },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <Section title="家庭名称" description="显示在 App 标题与家庭成员加入页">
        <div className="flex gap-2">
          <Input
            value={familyName}
            maxLength={30}
            aria-label="家庭名称"
            onChange={(event) => setFamilyName(event.target.value)}
          />
          <Button
            type="primary"
            disabled={!nameDirty}
            loading={updateFamily.isPending}
            onClick={() =>
              updateFamily.mutate(
                { familyName: familyName.trim(), version: family.version },
                {
                  onSuccess: () => message.success('家庭名称已更新'),
                  onError: (error) => {
                    message.error(errorMessage(error));
                    void familyQuery.refetch();
                  },
                },
              )
            }
          >
            保存
          </Button>
        </div>
      </Section>

      <Section title="用餐提醒时间" description="每个餐次最多 5 个时间点，保存在服务端">
        {MEAL_OPTIONS.map((option) => {
          const setting = findMealSetting(option.value);
          if (!setting) {
            return (
              <div key={option.value} className="flex items-center gap-2">
                <span className="w-12 shrink-0 text-sm">{option.label}</span>
                <span className="text-xs text-ink-muted">该餐次尚未初始化</span>
              </div>
            );
          }
          return (
            <div key={option.value} className="flex flex-wrap items-center gap-2">
              <span className="w-12 shrink-0 text-sm">{option.label}</span>
              {setting.reminderTimes.length === 0 ? (
                <span className="text-xs text-ink-muted">未设置</span>
              ) : (
                setting.reminderTimes.map((time) => (
                  <span
                    key={time}
                    className="flex items-center gap-1 rounded border border-line px-2 py-1 text-xs"
                  >
                    {time}
                    <button
                      type="button"
                      aria-label={`删除${option.label}提醒 ${time}`}
                      className="text-ink-muted hover:text-ink"
                      onClick={() => removeReminder(option.value, time)}
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
              <TimePicker
                format="HH:mm"
                minuteStep={5}
                value={null}
                aria-label={`添加${option.label}提醒时间`}
                placeholder="添加"
                disabled={setting.reminderTimes.length >= 5 || updateMealSetting.isPending}
                onChange={(value) => {
                  if (value) addReminder(option.value, value.format('HH:mm'));
                }}
              />
            </div>
          );
        })}
      </Section>

      <Section title="通知开关" description="控制站内提醒的生成范围">
        {NOTIFICATION_FIELDS.map((field) => (
          <div key={field.key} className="flex items-center justify-between gap-3">
            <span className="text-sm">{field.label}</span>
            <Switch
              checked={notificationSettings[field.key]}
              aria-label={field.label}
              loading={updateNotificationSettings.isPending}
              onChange={(checked) =>
                updateNotificationSettings.mutate(
                  { ...notificationSettings, [field.key]: checked },
                  {
                    onSuccess: () => message.success('通知设置已更新'),
                    onError: (error) => message.error(errorMessage(error)),
                  },
                )
              }
            />
          </div>
        ))}
      </Section>

      <Section title="家庭成员邀请码" description="旧邀请码在轮换后立即失效">
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-sm text-ink-muted">
            出于安全考虑不回显旧邀请码；忘记时轮换一组新码即可。
          </span>
          <Button danger onClick={() => setRotateOpen(true)}>
            轮换邀请码
          </Button>
        </div>
        {rotatedCode ? (
          <Alert
            type="warning"
            showIcon
            message="新邀请码（只显示这一次，请立即保存）"
            description={<span className="font-mono text-base">{rotatedCode}</span>}
          />
        ) : null}
      </Section>

      <Section title="成员与权限" description="「菜单编辑」成员可维护菜品、类型与图片库">
        <MemberSettingsSection familyId={familyId} currentMemberId={member?.id ?? ''} />
      </Section>

      <Section title="评价汇总" description="按菜品统计的用餐评价（仅管理员可见）">
        {summaryQuery.isPending ? (
          <p className="text-sm text-ink-muted">正在加载…</p>
        ) : summaryQuery.isError ? (
          <p className="text-sm text-ink-muted">评价汇总加载失败。</p>
        ) : (summaryQuery.data?.items.length ?? 0) === 0 ? (
          <p className="text-sm text-ink-muted">还没有评价数据。</p>
        ) : (
          <div className="flex flex-col gap-2">
            {summaryQuery.data?.items.map((row) => (
              <div
                key={row.dishId}
                className="flex items-center justify-between gap-3 rounded-lg border border-line p-2"
              >
                <span className="min-w-0 truncate text-sm">{row.dishName}</span>
                <span className="shrink-0 text-xs text-ink-muted">
                  {row.reviewCount} 次评价 · 平均 {row.averageTasteScore} 分 · 想再吃{' '}
                  {row.eatAgainCount} 次
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>

      <ConfirmActionModal
        open={rotateOpen}
        title="轮换邀请码？"
        description="轮换后旧邀请码立即失效，已加入的成员不受影响；新邀请码只会显示一次。"
        confirmText="轮换"
        danger
        loading={rotateInvite.isPending}
        onConfirm={() => {
          rotateInvite.mutate(undefined, {
            onSuccess: (result) => {
              setRotateOpen(false);
              setRotatedCode(result.inviteCode);
            },
            onError: (error) => {
              setRotateOpen(false);
              message.error(errorMessage(error));
            },
          });
        }}
        onCancel={() => setRotateOpen(false)}
      />
    </div>
  );
}
