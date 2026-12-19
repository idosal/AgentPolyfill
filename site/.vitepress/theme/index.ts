import DefaultTheme from 'vitepress/theme-without-fonts'
import type { Theme } from 'vitepress'
import { h, ref } from 'vue'
import '@fontsource-variable/schibsted-grotesk/wght.css'
import './custom.css'
import Recording from './components/Recording.vue'
import CopyCommand from './components/CopyCommand.vue'
import PageMarkdown from './components/PageMarkdown.vue'
import CommunityList from './components/CommunityList.vue'
import CompatibilityLink from './components/CompatibilityLink.vue'
import CompatibilityMatrix from './components/CompatibilityMatrix.vue'

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'doc-footer-before': () => h(PageMarkdown),
    })
  },
  enhanceApp({ app }) {
    app.component('Recording', Recording)
    app.component('CopyCommand', CopyCommand)
    app.component('CommunityList', CommunityList)
    app.provide('compatibility-url', ref('/compatibility'))
    app.component('CompatibilityLink', CompatibilityLink)
    app.component('CompatibilityMatrix', CompatibilityMatrix)
  },
} satisfies Theme
