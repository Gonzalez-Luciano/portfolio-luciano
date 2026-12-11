import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { SiteNav } from '@/components/SiteNav'
import { uiCopy } from '@/content'

// LanguageSwitch reads window.location through useSyncExternalStore (client-only SPA); not under test here.
vi.mock('@/components/LanguageSwitch', () => ({ LanguageSwitch: () => null }))

describe('SiteNav', () => {
  it('instruments only the CV link with the fixed event name', () => {
    const markup = renderToStaticMarkup(
      createElement(SiteNav, {
        ui: uiCopy('en'),
        locale: 'en',
        name: 'Luciano',
        avatar: null,
        cv: { url: '/cv/luciano-gonzalez-en.pdf', label: 'Download CV' },
        sections: [],
        activeSection: null,
        overScene: false,
        lightText: false,
        veilOpacity: 0,
        theme: 'light',
        onToggleTheme: () => undefined,
      }),
    )

    // The controls render twice (desktop bar and mobile menu dialog); both CV links carry the same event.
    expect(markup.match(/data-umami-event="cv-download"/g)).toHaveLength(2)
    expect(markup.match(/data-umami-event=/g)).toHaveLength(2)
    expect(markup).not.toMatch(/data-umami-event-[^=]+=/)
  })
})
