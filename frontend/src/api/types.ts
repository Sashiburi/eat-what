/**
 * 契约类型（spec.md §6 / ADR-FE-005）。
 *
 * 语义基线来自 backend/spec.md 与在线 OpenAPI（GET /api/openapi.json）。
 * 后端补齐 OpenAPI schema 组件之前，本文件由人工与契约同步评审；
 * 之后切换为 openapi-typescript 生成物。页面不得重复定义请求/响应 DTO。
 */

export type Role = 'admin' | 'member';
export type MealType = 'breakfast' | 'lunch' | 'dinner';
/** PENDING 仅为「待点餐」的展示语义，不落库（spec.md §6）。 */
export type OrderStatus = 'PENDING' | 'PLACED';
export type MealResult = 'EATEN' | 'UNEATEN';
export type Satiety = 'INSUFFICIENT' | 'JUST_RIGHT' | 'TOO_FULL';
export type ResourceStatus = 'ACTIVE' | 'INACTIVE';

/* ── 响应包裹（spec.md §7.1）────────────────────────────────────────────── */

export interface ApiMeta {
  requestId: string;
  page?: number;
  pageSize?: number;
  total?: number;
}

export interface ApiSuccess<T> {
  data: T;
  meta?: ApiMeta;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}

/* ── 系统与鉴权 ─────────────────────────────────────────────────────────── */

export interface SystemStatus {
  setupRequired: boolean;
  /** 已初始化但管理员还没有用户名密码：前端引导先设置凭据（老数据升级场景） */
  adminCredentialsRequired?: boolean;
  /** YYYY-MM-DD，日期条与锁定判断的服务端基线 */
  serverDate: string;
  /** ISO 8601 带时区 */
  serverTime: string;
  timezone: string;
  apiVersion: string;
}

export interface SessionMember {
  id: string;
  familyId: string;
  nickname: string;
  role: Role;
  /** 仅 role=member 有效；admin 恒为 true */
  canEditMenu: boolean;
  /** 成员自身的通知开关（GET /auth/me 返回；缺省视为全部开启） */
  notificationSettings?: NotificationSettings;
}

export interface MemberSummary {
  id: string;
  nickname: string;
  role: Role;
  canEditMenu: boolean;
  active: boolean;
  version: number;
}

export interface MealSetting {
  reminderTimes: string[];
  version: number;
}

export interface NotificationSettings {
  dishPoolUpdates: boolean;
  orderUpdates: boolean;
  reminders: boolean;
}

/** GET /family 的餐次设置项：**数组**返回，且只包含已存在的餐次（用 find 查找并处理缺失）。 */
export interface FamilyMealSetting extends MealSetting {
  mealType: MealType;
}

/** GET /family 中的活跃成员摘要（详细列表见 GET /family/members）。 */
export interface FamilyMemberBrief {
  id: string;
  nickname: string;
  role: Role;
  canEditMenu: boolean;
}

/**
 * GET /family 的真实响应结构（Phase 7 联调校正）：
 * 不含邀请码与通知设置 —— 邀请码只有 rotate 时返回明文；通知开关在 /auth/me。
 */
export interface FamilyInfo {
  id: string;
  name: string;
  timezone: string;
  version: number;
  mealSettings: FamilyMealSetting[];
  members: FamilyMemberBrief[];
}

export interface Preferences {
  tasteTags: string[];
  commonNotes: string[];
}

/* ── 菜品池与图片库 ─────────────────────────────────────────────────────── */

export interface DishOption {
  id: string;
  name: string;
  type: 'ADD' | 'REMOVE';
}

export interface DishType {
  id: string;
  name: string;
  displayOrder: number;
  status: ResourceStatus;
  /** 按 mealType 查询类型导航时返回 */
  availableDishCount?: number;
  version: number;
}

/** GET /dish-images 列表项（主键字段名是 dishImageId，与菜品 id 区分）。 */
export interface DishImage {
  dishImageId: string;
  /** 私有服务器地址：/uploads/dish-images/... */
  url: string;
  originalName: string;
  size: number;
  width: number;
  height: number;
  /** 被菜品引用次数；为 0 才可删除（否则 409 DISH_IMAGE_IN_USE） */
  referenceCount: number;
  createdAt: string;
}

/** GET /dish-images 的分页响应（后端把分页信息平铺在 data 内，非 meta）。 */
export interface DishImagePage {
  items: DishImage[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Dish {
  id: string;
  name: string;
  imageId: string | null;
  /** 服务端展开的展示地址；空为统一占位图 */
  imageUrl: string | null;
  description: string;
  ingredients: string[];
  tasteTags: string[];
  nutritionTags: string[];
  dishTypeIds: string[];
  dishTypes?: Pick<DishType, 'id' | 'name'>[];
  /** 必填，1-3 项 */
  applicableMeals: MealType[];
  options: DishOption[];
  prepMinutes: number | null;
  displayOrder: number;
  recommended: boolean;
  /** 仅管理端可见 */
  adminNote: string;
  status: ResourceStatus;
  version: number;
}

/* ── 订单与评价 ─────────────────────────────────────────────────────────── */

export interface DishSnapshot {
  name: string;
  imageUrl: string | null;
  description: string;
  ingredients: string[];
  tasteTags: string[];
  nutritionTags: string[];
  quantity: number;
  selectedOptions: DishOption[];
  // 注意：不含份量字段（份量由实际备餐决定）
}

export interface OrderItem {
  id: string;
  /** 菜品删除或停用后可为空（历史订单只依赖快照） */
  dishId: string | null;
  dishName: string;
  /** 1-5 */
  quantity: number;
  selectedOptions: DishOption[];
  snapshot: DishSnapshot;
}

export interface MealReview {
  tasteScore: 1 | 2 | 3 | 4 | 5;
  satiety: Satiety;
  eatAgain: boolean;
  comment: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * 订单状态日志事件（后端 order_status_logs.event）。
 * 保留已知字面量提示，同时允许未知值（后端新增事件时不至于崩溃）。
 */
export type OrderLogEvent =
  | 'SUBMIT'
  | 'MODIFY'
  | 'CANCEL'
  | 'LOCK'
  | 'MEAL_RESULT'
  | (string & {});

/** 订单状态时间线条目（GET /orders/:id 的 logs，按时间升序）。 */
export interface OrderLog {
  id: string;
  actorMemberId: string;
  event: OrderLogEvent;
  fromValue: string | null;
  toValue: string | null;
  reason: string;
  createdAt: string;
}

export interface Order {
  id: string;
  /** 点餐人（提交人） */
  memberId: string;
  memberNickname: string;
  /** 订单日（用餐日期）YYYY-MM-DD */
  orderDate: string;
  mealType: MealType;
  status: OrderStatus;
  /** 订单日当天 24 点后由服务端置为 true（订单日当天仍可修改/取消） */
  locked: boolean;
  mealResult: MealResult | null;
  mealResultNote: string | null;
  /** 用餐结果记录时间/记录人（未记录为 null） */
  mealResultAt: string | null;
  mealResultBy: string | null;
  note: string;
  items: OrderItem[];
  /** 提交 / 修改 / 取消 / 用餐结果 的完整时间线 */
  logs: OrderLog[];
  version: number;
  submittedAt: string;
  lastModifiedAt: string;
  lastModifiedBy: string;
  /** 最后一次修改人昵称（共享菜单展示「谁改的」） */
  lastModifiedByNickname: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  review: MealReview | null;
}

/** GET /orders 列表项：不含菜品明细（明细仅在详情接口返回），摘要展示依赖 detail。 */
export interface OrderSummary {
  id: string;
  orderDate: string;
  mealType: MealType;
  status: OrderStatus;
  locked: boolean;
  memberId: string;
  memberNickname: string;
  mealResult: MealResult | null;
  version: number;
  submittedAt: string | null;
  /** 最后一次修改时间与修改人昵称（共享菜单展示「谁改了菜单」） */
  lastModifiedAt: string | null;
  lastModifiedByNickname: string | null;
  /** 菜品数量与菜品名摘要（共享菜单相互可见：点了多少个菜、点了什么） */
  itemCount: number;
  dishNames: string | null;
  cancelledAt: string | null;
}

/** dashboard 中的订单简报（不含菜品明细；需要摘要时另取 GET /orders/:id）。 */
export interface DashboardOrderBrief {
  id: string;
  status: OrderStatus;
  version: number;
  isLocked: boolean;
}

export interface DashboardMeal {
  mealType: MealType;
  orderDate: string;
  /** 服务端判定：订单日已过为 true（无订单时也表示该餐次已不可补点） */
  isLocked: boolean;
  availableDishCount: number;
  /** null 呈现为「待点餐」 */
  order: DashboardOrderBrief | null;
}

export interface DashboardTodo {
  /** 今日已锁定但未点餐的餐次 */
  todayMissingOrders: Array<{ mealType: MealType }>;
  /** 应记录但尚未记录用餐结果的订单（order_date <= 服务端今日） */
  missingMealResults: Array<{
    id: string;
    orderDate: string;
    mealType: MealType;
    memberId: string;
  }>;
}

export interface Dashboard {
  date: string;
  meals: DashboardMeal[];
  /** 仅 admin / canEditMenu 返回 */
  pendingOrderCount?: number;
  todos?: DashboardTodo;
}

/** GET /admin/reviews/summary 行（仅管理员）。 */
export interface ReviewSummary {
  dishId: string;
  dishName: string;
  reviewCount: number;
  averageTasteScore: number;
  eatAgainCount: number;
}

/* ── 站内提醒 ───────────────────────────────────────────────────────────── */

export type NotificationType =
  | 'DISH_POOL_UPDATED'
  | 'ORDER_SUBMITTED'
  | 'ORDER_MODIFIED'
  | 'ORDER_CANCELLED'
  | 'ORDER_LOCKED'
  | 'MEAL_RESULT_MARKED'
  | 'MISSING_ORDER'
  | 'DISH_IMAGE_UPDATED';

export type NotificationEntityType = 'DISH' | 'DISH_TYPE' | 'DISH_IMAGE' | 'ORDER' | 'MEAL';

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: NotificationEntityType;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

/* ── 写请求体 ───────────────────────────────────────────────────────────── */

export interface OrderItemInput {
  dishId: string;
  /** 1-5 */
  quantity: number;
  selectedOptionIds: string[];
}

export interface AdminOverrideInput {
  /** 1-200 字，订单日之前的代点/代改/代取消必填 */
  reason: string;
}

export interface OrderCreateInput {
  date: string;
  mealType: MealType;
  note?: string;
  items: OrderItemInput[];
  adminOverride?: AdminOverrideInput | null;
}

export interface OrderPatchInput extends OrderCreateInput {
  version: number;
}

export interface OrderCancelInput {
  reason?: string;
  version: number;
}

export interface MealResultInput {
  result: MealResult;
  note?: string;
}

export interface MealResultBatchInput {
  orderIds: string[];
  result: MealResult;
  note?: string;
}

export interface ReviewInput {
  tasteScore: number;
  satiety: Satiety;
  eatAgain: boolean;
  comment?: string;
}

export interface DishCreateInput {
  name: string;
  imageId: string | null;
  description?: string;
  ingredients: string[];
  tasteTags: string[];
  nutritionTags: string[];
  applicableMeals: MealType[];
  dishTypeIds: string[];
  options: DishOption[];
  prepMinutes: number | null;
  displayOrder: number;
  recommended: boolean;
  adminNote?: string;
}

export interface DishPatchInput extends Partial<DishCreateInput> {
  version: number;
}

export interface DishTypeCreateInput {
  name: string;
}

export interface DishTypePatchInput {
  name?: string;
  displayOrder?: number;
  version: number;
}

export interface MenuEditPatchInput {
  canEditMenu: boolean;
  version: number;
}

export interface FamilyPatchInput {
  familyName: string;
  version: number;
}

export interface PreferencePatchInput {
  tasteTags: string[];
  commonNotes: string[];
}

export interface MealSettingInput {
  /** HH:mm，最多 5 项 */
  reminderTimes: string[];
  version: number;
}

export interface NotificationSettingsInput {
  dishPoolUpdates: boolean;
  orderUpdates: boolean;
  reminders: boolean;
}

export interface DishImageUploadResult {
  dishImageId: string;
  url: string;
  width: number;
  height: number;
  size: number;
  referenceCount: number;
}

/* ── 鉴权（setup / join / admin access）────────────────────────────────── */

export interface SetupInput {
  familyName: string;
  adminNickname: string;
}

export interface SetupResult {
  familyId: string;
  admin: { id: string; nickname: string; role: 'admin'; canEditMenu: boolean };
  /** 仅在本次响应中返回明文，界面需提示一次性展示 */
  inviteCode: string;
}

export interface JoinInput {
  inviteCode: string;
  nickname: string;
}

export interface JoinResult {
  memberId: string;
  familyId: string;
  nickname: string;
  role: Role;
  canEditMenu: boolean;
}

export interface AdminAccessInput {
  adminNickname: string;
}
