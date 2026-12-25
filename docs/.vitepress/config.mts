import { defineConfig, type DefaultTheme } from 'vitepress'
import { levels, modules, reference, lessonPath } from './course'

// For GitHub Pages project sites set DOCS_BASE=/<repo-name>/ (the deploy workflow does this automatically).
const base = process.env.DOCS_BASE || '/'
// Used by <LabLink> to point at lab code. The deploy workflow sets it from the GitHub repository.
const courseRepo = process.env.COURSE_REPO || 'https://github.com/YOUR-USER/docker-course'

const sidebar: DefaultTheme.SidebarItem[] = [
  {
    text: '🧭 Your progress',
    link: '/progress',
  },
  ...levels.map((level) => ({
    text: `${level.icon} ${level.label}`,
    items: modules
      .filter((m) => m.level === level.id)
      .map((m) => ({
        text: `${m.id} · ${m.title}`,
        collapsed: m.id !== '00',
        items: m.lessons.map((l) => ({
          text: l.slug === 'lab' ? `🧪 ${l.title}` : l.title,
          link: lessonPath(m, l),
        })),
      })),
  })),
  {
    text: `📚 ${reference.title}`,
    collapsed: true,
    items: reference.pages.map((p) => ({
      text: p.title,
      link: p.slug === 'index' ? reference.base : reference.base + p.slug,
    })),
  },
]

export default defineConfig({
  title: 'Docker Course',
  description: 'Docker from your first container to production: a free, hands-on course.',
  base,
  cleanUrls: true,
  lang: 'en-US',
  srcExclude: ['**/SPEC.md', '**/README.md'],
  lastUpdated: false,
  ignoreDeadLinks: [/^https?:\/\/localhost/, /^http:\/\/127\.0\.0\.1/],
  head: [['link', { rel: 'icon', href: `${base}favicon.svg` }]],
  markdown: {
    lineNumbers: false,
  },
  themeConfig: {
    // custom key read by <LabLink>
    courseRepo,
    logo: '/favicon.svg',
    nav: [
      { text: 'Start', link: '/start/' },
      { text: 'Modules', link: '/progress' },
      { text: 'Capstone', link: '/modules/13-capstone/' },
      { text: 'Reference', link: '/reference/' },
    ],
    sidebar,
    search: { provider: 'local' },
    outline: { level: [2, 3], label: 'On this page' },
    socialLinks: [{ icon: 'github', link: courseRepo }],
    footer: {
      message: 'Free & open course. Text, animated walkthroughs, curated videos and hands-on labs.',
    },
    docFooter: { prev: 'Previous', next: 'Next' },
  },
} as any)
