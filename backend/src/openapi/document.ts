export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: '今天吃什么 API',
    version: '1.0.0',
    description: '单家庭私有部署的孕期点菜 REST API。请求和响应语义以 backend/spec.md 为准。'
  },
  servers: [{ url: '/api/v1' }],
  paths: {
    '/system/status': { get: { operationId: 'getSystemStatus', responses: { '200': { description: '系统状态' } } } },
    '/setup': { post: { operationId: 'setupSystem', responses: { '201': { description: '初始化成功' } } } },
    '/auth/join': { post: { operationId: 'joinFamily', responses: { '201': { description: '加入成功' } } } },
    '/auth/me': { get: { operationId: 'getCurrentMember', responses: { '200': { description: '当前成员' } } } },
    '/auth/logout': { post: { operationId: 'logout', responses: { '204': { description: '退出成功' } } } },
    '/family': { get: { operationId: 'getFamily', responses: { '200': { description: '家庭信息' } } }, patch: { operationId: 'patchFamily', responses: { '200': { description: '家庭已更新' } } } },
    '/dish-types': { get: { operationId: 'listDishTypes', responses: { '200': { description: '菜品类型列表' } } }, post: { operationId: 'createDishType', responses: { '201': { description: '菜品类型已创建' } } } },
    '/dishes': { get: { operationId: 'listDishes', responses: { '200': { description: '固定菜品池' } } }, post: { operationId: 'createDish', responses: { '201': { description: '菜品已创建' } } } },
    '/orders': { get: { operationId: 'listOrders', responses: { '200': { description: '订单列表' } } }, post: { operationId: 'createOrder', responses: { '201': { description: '订单已创建' } } } },
    '/dashboard': { get: { operationId: 'getDashboard', responses: { '200': { description: '首页汇总' } } } },
    '/notifications': { get: { operationId: 'listNotifications', responses: { '200': { description: '站内提醒' } } } }
  }
} as const;
