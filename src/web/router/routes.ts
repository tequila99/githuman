import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: () => import('@/layouts/MainLayout.vue'),
    children: [
      {
        path: 'files/open',
        component: () => import('@/pages/ProjectFilePage.vue')
      },
      { path: '', component: () => import('@/pages/IndexPage.vue') },
      {
        path: 'journal',
        name: 'journal',
        component: () => import('@/pages/JournalPage.vue')
      },
      {
        path: 'notes',
        name: 'notes',
        component: () => import('@/pages/NotesPage.vue')
      },
      {
        path: 'notes/:storageId/document/:id',
        name: 'note-document',
        component: () => import('@/pages/NotesPage.vue')
      },
      {
        path: 'wiki',
        name: 'wiki',
        component: () => import('@/pages/WikiPage.vue')
      },
      {
        path: 'wiki/:wikiId/:slug?',
        name: 'wiki-page',
        component: () => import('@/pages/WikiPage.vue')
      },
      {
        path: 'tasks',
        name: 'tasks',
        component: () => import('@/pages/TasksPage.vue')
      },
      {
        path: 'tasks/:id',
        name: 'task',
        component: () => import('@/pages/TasksPage.vue')
      },
      {
        path: 'artifacts',
        name: 'artifacts',
        component: () => import('@/pages/ArtifactsPage.vue')
      },
      { path: 'reviews', component: () => import('@/pages/ReviewsPage.vue') },
      {
        path: 'reviews/:id',
        component: () => import('@/pages/ReviewDetailPage.vue')
      }
    ]
  },

  // Pairing page for a LAN device without access (ADR 0079).
  {
    path: '/access',
    name: 'access',
    component: () => import('@/pages/AccessPage.vue')
  },

  {
    path: '/:catchAll(.*)*',
    component: () => import('@/pages/ErrorNotFound.vue')
  }
]

export default routes
