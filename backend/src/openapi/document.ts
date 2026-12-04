export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: '今天吃什么 API',
    version: '1.1.0',
    description: '单家庭私有部署的家庭点菜 REST API。订单状态为 PENDING/PLACED 并在订单日 0 点自动锁定；菜单编辑权限、家庭图片库与用餐结果语义以 backend/spec.md 为准。'
  },
  servers: [{ url: '/api/v1' }],
  paths: {
    '/system/status': { get: { operationId: 'getSystemStatus', responses: { '200': { description: '系统状态' } } } },
    '/setup': { post: { operationId: 'setupSystem', responses: { '201': { description: '初始化成功' } } } },
    '/auth/join': { post: { operationId: 'joinFamily', responses: { '201': { description: '加入成功' } } } },
    '/auth/admin/access': { post: { operationId: 'adminAccess', responses: { '201': { description: '管理员会话已恢复' } } } },
    '/auth/me': { get: { operationId: 'getCurrentMember', responses: { '200': { description: '当前成员（含 canEditMenu）' } } } },
    '/auth/logout': { post: { operationId: 'logout', responses: { '204': { description: '退出成功' } } } },
    '/family': { get: { operationId: 'getFamily', responses: { '200': { description: '家庭信息' } } }, patch: { operationId: 'patchFamily', responses: { '200': { description: '家庭已更新' } } } },
    '/family/invite/rotate': { post: { operationId: 'rotateInviteCode', responses: { '200': { description: '邀请码已轮换' } } } },
    '/family/members': { get: { operationId: 'listFamilyMembers', responses: { '200': { description: '家庭成员列表（含 role、canEditMenu）' } } } },
    '/family/members/{memberId}/menu-edit': { patch: { operationId: 'patchMemberMenuEdit', parameters: [{ name: 'memberId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '菜单编辑权限已更新' }, '409': { description: '版本冲突' } } } },
    '/preferences': { get: { operationId: 'getPreferences', responses: { '200': { description: '本人偏好' } } }, patch: { operationId: 'patchPreferences', responses: { '200': { description: '偏好已更新' } } } },
    '/settings/meals/{mealType}': { put: { operationId: 'putMealSetting', parameters: [{ name: 'mealType', in: 'path', required: true, schema: { type: 'string', enum: ['breakfast', 'lunch', 'dinner'] } }], responses: { '200': { description: '餐次提醒时间已更新（无截止时间）' } } } },
    '/settings/notifications': { patch: { operationId: 'patchNotificationSettings', responses: { '200': { description: '提醒开关已更新' } } } },
    '/dish-images': {
      get: { operationId: 'listDishImages', responses: { '200': { description: '家庭图片库分页列表（含引用次数）' } } },
      post: { operationId: 'uploadDishImage', responses: { '201': { description: '图片已上传并写入家庭图片库' } } }
    },
    '/dish-images/{dishImageId}': { delete: { operationId: 'deleteDishImage', parameters: [{ name: 'dishImageId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '图片已删除' }, '409': { description: 'DISH_IMAGE_IN_USE：图片仍被菜品引用' } } } },
    '/dish-types': {
      get: { operationId: 'listDishTypes', responses: { '200': { description: '菜品类型列表（家庭成员需 mealType 参数）' } } },
      post: { operationId: 'createDishType', responses: { '201': { description: '菜品类型已创建' } } }
    },
    '/dish-types/{dishTypeId}': { patch: { operationId: 'patchDishType', parameters: [{ name: 'dishTypeId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '菜品类型已更新' } } } },
    '/dish-types/{dishTypeId}/activate': { post: { operationId: 'activateDishType', parameters: [{ name: 'dishTypeId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '类型已启用' } } } },
    '/dish-types/{dishTypeId}/deactivate': { post: { operationId: 'deactivateDishType', parameters: [{ name: 'dishTypeId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '类型已停用' } } } },
    '/dishes': {
      get: { operationId: 'listDishes', responses: { '200': { description: '固定菜品池（家庭成员需 mealType 参数，仅启用菜品）' } } },
      post: { operationId: 'createDish', responses: { '201': { description: '菜品已创建（可含 imageId）' } } }
    },
    '/dishes/{dishId}': {
      get: { operationId: 'getDish', parameters: [{ name: 'dishId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '菜品详情' } } },
      patch: { operationId: 'patchDish', parameters: [{ name: 'dishId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '菜品已更新' } } }
    },
    '/dishes/{dishId}/duplicate': { post: { operationId: 'duplicateDish', parameters: [{ name: 'dishId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '201': { description: '菜品已复制' } } } },
    '/dishes/{dishId}/activate': { post: { operationId: 'activateDish', parameters: [{ name: 'dishId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '菜品已启用' } } } },
    '/dishes/{dishId}/deactivate': { post: { operationId: 'deactivateDish', parameters: [{ name: 'dishId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '菜品已停用' } } } },
    '/orders': {
      get: { operationId: 'listOrders', responses: { '200': { description: '订单列表（家庭成员默认只看自己）' } } },
      post: { operationId: 'createOrder', responses: { '201': { description: '订单已创建，状态固定为 PLACED' } } }
    },
    '/orders/{orderId}': {
      get: { operationId: 'getOrder', parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '订单详情（含快照、状态日志、用餐结果、评价）' } } },
      patch: { operationId: 'patchOrder', parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '订单已修改' }, '422': { description: 'ORDER_LOCKED：订单日已到' } } }
    },
    '/orders/{orderId}/cancel': { post: { operationId: 'cancelOrder', parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '订单已取消（订单日之前）' }, '422': { description: 'ORDER_LOCKED：订单日已到' } } } },
    '/orders/{orderId}/meal-result': { post: { operationId: 'markMealResult', parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '用餐结果已标记' }, '422': { description: 'MEAL_RESULT_ALREADY_SET：已标记过' } } } },
    '/orders/batch/meal-result': { patch: { operationId: 'batchMarkMealResult', responses: { '200': { description: '批量标记结果（逐笔返回成功/失败）' } } } },
    '/orders/{orderId}/review': {
      get: { operationId: 'getOrderReview', parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: '评价详情' } } },
      put: { operationId: 'putOrderReview', parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '201': { description: '评价已创建（要求 mealResult=EATEN）' }, '422': { description: 'REVIEW_NOT_ALLOWED' } } }
    },
    '/admin/reviews/summary': { get: { operationId: 'getReviewSummary', responses: { '200': { description: '菜品评价汇总' } } } },
    '/dashboard': { get: { operationId: 'getDashboard', responses: { '200': { description: '首页汇总（含 orderDate、isLocked）' } } } },
    '/notifications': {
      get: { operationId: 'listNotifications', responses: { '200': { description: '站内提醒' } } },
      post: { operationId: 'markNotificationRead', responses: { '200': { description: '已读' } } }
    },
    '/notifications/read-all': { post: { operationId: 'markAllNotificationsRead', responses: { '200': { description: '全部已读' } } } }
  }
} as const;
