import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { Aim, DataBoard, InfoFilled, Management, MapLocation, Setting } from '@element-plus/icons-vue'
import { userStore } from '../stores/user'
const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'Overview',
    component: () => import('../views/OverviewView.vue'),
    meta: {
      title: '概覽',
      icon: DataBoard,
      showInMenu: true
    }
  },
  {
    path: '/AGVC',
    name: 'AGVC',
    component: () => import('../views/AGVC.vue'),
    meta: {
      title: '場域資訊',
      icon: MapLocation,
      showInMenu: true
    }
  },
  {
    path: '/EquipmentStatus/:id/:type',
    name: 'EquipmentStatus',
    component: () => import('../views/EquipmentStatusView.vue'),
    meta: {
      title: '設備狀態',
      icon: InfoFilled,
      showInMenu: false
    }
  },
  {
    path: '/version',
    name: 'Version',
    component: () => import('../views/VersionListView.vue'),
    meta: {
      title: '系統版本管理',
      icon: Management,
      showInMenu: true
    }
  },
  {
    path: '/settings',
    name: 'Settings',
    component: () => import('../views/SettingsView.vue'),
    meta: {
      title: '管理與設定',
      icon: Setting,
      showInMenu: true
    }
  },
  {
    // 系統管理者限定：選單只在登入系統管理者時顯示，未登入直接開網址會轉到登入頁
    path: '/troubleshoot',
    name: 'Troubleshoot',
    component: () => import('../views/TroubleshootView.vue'),
    meta: {
      title: '問題排查',
      icon: Aim,
      showInMenu: true,
      adminOnly: true
    }
  },
  {
    path: '/login',

    name: 'Login',
    component: () => import('../views/Login.vue'),
    meta: {
      title: '登入',
      showInMenu: false,
      layout: 'blank'
    }
  }
]

const router = createRouter({
  history: createWebHashHistory('/warroom_frontend/'),
  routes
})

// 系統管理者限定的頁面：未登入系統管理者時先登入，登入後回到原頁面
router.beforeEach(to => {
  if (to.meta.adminOnly && !userStore().isAdmin) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
})

export const menuRoutes = routes.filter(route => route.meta && route.meta.showInMenu)
  .map(route => {
    return {
      path: route.path,
      name: route.name,
      icon: route.meta?.icon,
      title: route.meta?.title,
      showInMenu: route.meta?.showInMenu,
      adminOnly: route.meta?.adminOnly === true
    }
  });


export default router 