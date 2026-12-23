import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vitepress'

const repo = 'https://github.com/idosal/AgentPolyfill'
const site = 'https://agentpolyfill.com'
// The mark and the social card have stable file names. Give caches a new
// URL whenever og/render.mjs produces different artwork.
function artwork(name: string) {
  const bytes = readFileSync(new URL('../public/' + name, import.meta.url))
  return '/' + name + '?v=' + createHash('sha256').update(bytes).digest('hex').slice(0, 12)
}
const ogImage = site + artwork('og.jpg')
const ogAlt = 'AgentPolyfill. Use the latest agentic protocols wherever your users are. An orange key with a white slash and two brass pins.'
// A recording from the repository keeps its file name when it is recorded
// again, so Recording.vue puts its hash in the URL, as it does for the cuts: a
// browser, or the video Worker's cache in a data centre, that kept the old one
// fetches the new one. scripts/media.mjs copies these files in before a build.
const mediaDir = new URL('../public/media/', import.meta.url)
const mediaVersions = Object.fromEntries(
  readdirSync(mediaDir)
    .filter((file) => /\.(mp4|jpg)$/.test(file))
    .map((file) => [file, createHash('sha256').update(readFileSync(new URL(file, mediaDir))).digest('hex').slice(0, 12)]),
)
// GitHub's code colours are drawn for white and near-black. On this site's warm
// code background these fall under 4.5:1, so each moves to the nearest shade that passes.
const codeColors: Record<string, string> = {
  '--shiki-light:#D73A49': '--shiki-light:#C02F3E',
  '--shiki-light:#22863A': '--shiki-light:#1F7A35',
  '--shiki-light:#6A737D': '--shiki-light:#5F6771',
  '--shiki-dark:#6A737D': '--shiki-dark:#929AA3',
}
const description =
  'Use the latest agentic protocols wherever your users are. Bundle it into your plugin, or install it in your agent.'

export default defineConfig({
  lang: 'en',
  title: 'AgentPolyfill',
  description,
  cleanUrls: true,
  lastUpdated: false,

  head: [
    ['link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: artwork('favicon-32.png') }],
    ['link', { rel: 'icon', type: 'image/svg+xml', sizes: 'any', href: artwork('mark.svg') }],
    ['link', { rel: 'apple-touch-icon', sizes: '180x180', href: artwork('apple-touch-icon.png') }],
    ['meta', { name: 'theme-color', content: '#f8f1e9', media: '(prefers-color-scheme: light)' }],
    ['meta', { name: 'theme-color', content: '#1c1917', media: '(prefers-color-scheme: dark)' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'AgentPolyfill' }],
    ['meta', { property: 'og:image', content: ogImage }],
    ['meta', { property: 'og:image:type', content: 'image/jpeg' }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    ['meta', { property: 'og:image:alt', content: ogAlt }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:image', content: ogImage }],
    ['meta', { name: 'twitter:image:alt', content: ogAlt }],
  ],

  sitemap: { hostname: site },

  // The community directory lives at the repository's root
  // (../community/polyfills.json); let the dev server read it.
  vite: {
    server: { fs: { allow: ['..'] } },
    define: { __MEDIA_VERSIONS__: JSON.stringify(mediaVersions) },
    // VitePress 1.6.4 can run a queued outline update after Back has
    // unmounted the guide. Remove this guard when upstream cancels it.
    plugins: [{
      name: 'guard-unmounted-guide-outline',
      enforce: 'pre',
      transform(source, id) {
        if (!id.endsWith('/vitepress/dist/client/theme-default/composables/outline.js')) return
        return source.replace('if (!isAsideEnabled.value)', 'if (!marker.value || !container.value || !isAsideEnabled.value)')
      },
    }],
  },

  // Each page's Markdown copy, written by scripts/agents.mjs after the build.
  transformHead({ pageData, assets }) {
    // The text face, fetched with the CSS rather than after it.
    const font = assets.find((a) => /schibsted-grotesk-latin-wght-normal\.[\w-]+\.woff2$/.test(a))
    const preload = font ? [['link', { rel: 'preload', href: font, as: 'font', type: 'font/woff2', crossorigin: '' }]] : []
    // The landing page's module is drawn inside an SVG, where the browser finds it late.
    const hero = pageData.relativePath === 'index.md' && assets.find((a) => /\/module\.[\w-]+\.webp$/.test(a))
    if (hero) preload.push(['link', { rel: 'preload', href: hero, as: 'image', type: 'image/webp', fetchpriority: 'high' }])
    if (pageData.isNotFound || pageData.relativePath === '404.md') return preload
    const page = pageData.relativePath.replace(/\.md$/, '')
    const url = new URL(page.replace(/(^|\/)index$/, '$1'), site + '/').href
    const pageTitle = pageData.title || 'AgentPolyfill'
    const title = pageTitle.includes('AgentPolyfill') ? pageTitle : pageTitle + ' | AgentPolyfill'
    const summary = pageData.description || description
    return [
      ...preload,
      ['link', { rel: 'canonical', href: url }],
      ['meta', { property: 'og:url', content: url }],
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: summary }],
      ['meta', { name: 'twitter:title', content: title }],
      ['meta', { name: 'twitter:description', content: summary }],
      ['link', { rel: 'alternate', type: 'text/markdown', href: `/${page}.md`, title: 'This page as Markdown' }],
      ['link', { rel: 'alternate', type: 'text/plain', href: '/llms.txt', title: 'llms.txt' }],
    ]
  },

  markdown: {
    theme: { light: 'github-light', dark: 'github-dark' },
    codeTransformers: [{
      name: 'readable-code-colors',
      span(node) {
        const style = node.properties.style
        if (typeof style !== 'string') return
        node.properties.style = style.split(';').map((rule) => codeColors[rule] ?? rule).join(';')
      },
    }],
  },

  themeConfig: {
    logo: { light: artwork('mark-light.svg'), dark: artwork('mark-dark.svg'), alt: '' },
    siteTitle: 'AgentPolyfill',

    nav: [
      { text: 'Docs', link: '/guide/introduction', activeMatch: '^/guide/(?!events|apps|skills|server-cards|ard|tasks|files)' },
      {
        text: 'Polyfills',
        activeMatch: '^/guide/(events|apps|skills|server-cards|ard|tasks|files)',
        items: [
          { text: 'Events', link: '/guide/events' },
          { text: 'Skills', link: '/guide/skills' },
          { text: 'Server Cards', link: '/guide/server-cards' },
          { text: 'Apps', link: '/guide/apps' },
          { text: 'Tasks', link: '/guide/tasks' },
          { text: 'Agentic Resource Discovery', link: '/guide/ard' },
          { text: 'Files (experimental)', link: '/guide/files' },
        ],
      },
      { component: 'CompatibilityLink' },
    ],

    sidebar: {
      '/guide/': [
        {
          text: 'Start',
          items: [
            { text: 'Introduction', link: '/guide/introduction' },
            { text: 'Bundle in a plugin', link: '/guide/plugin-authors' },
            { text: 'Try it and fix it', link: '/guide/try-and-fix' },
            { text: 'Install in an agent', link: '/guide/getting-started' },
            { text: 'Compatibility', link: '/compatibility' },
          ],
        },
        {
          text: 'Polyfills',
          items: [
            { text: 'Events', link: '/guide/events' },
            { text: 'Skills', link: '/guide/skills' },
            { text: 'Server Cards', link: '/guide/server-cards' },
            { text: 'Apps', link: '/guide/apps' },
            { text: 'Tasks', link: '/guide/tasks' },
            { text: 'Agentic Resource Discovery', link: '/guide/ard' },
            { text: 'Files (experimental)', link: '/guide/files' },
          ],
        },
        {
          text: 'Build',
          items: [
            { text: 'Build a polyfill', link: '/guide/build-a-polyfill' },
            { text: 'For spec authors', link: '/guide/spec-authors' },
            { text: 'Contributing', link: '/guide/contributing' },
            { text: 'Community', link: '/guide/community' },
          ],
        },
        {
          text: 'Reference',
          items: [
            { text: 'How it works', link: '/guide/how-it-works' },
            { text: 'Security', link: '/guide/security' },
            { text: 'About', link: '/about' },
            { text: 'Events that came with a plugin', link: '/guide/bundled-events' },
            { text: 'Polyfills that came with a plugin', link: '/guide/bundled-copies' },
          ],
        },
      ],
    },

    socialLinks: [
      { icon: 'github', link: repo, ariaLabel: 'AgentPolyfill on GitHub' },
    ],

    editLink: {
      pattern: `${repo}/edit/main/site/:path`,
      text: 'Edit this page on GitHub',
    },

    search: { provider: 'local' },

    outline: { level: [2, 3], label: 'On this page' },

    docFooter: { prev: 'Previous', next: 'Next' },

    footer: {
      message: '<a href="/about">About AgentPolyfill</a> · <a href="/guide/security">Security</a> · <a href="/guide/contributing">Contributing</a>',
      copyright: `Apache-2.0 · <a href="${repo}">Source on GitHub</a> · <a href="/llms.txt">llms.txt</a>`,
    },

    externalLinkIcon: true,
  },
})
