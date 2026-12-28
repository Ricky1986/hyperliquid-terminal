import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import Terminal from './views/Terminal.vue'
import './styles.scss'

const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: '/', name: 'trade', component: Terminal }],
})

createApp(App).use(createPinia()).use(router).mount('#app')
