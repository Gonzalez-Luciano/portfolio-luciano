import type { Page, Route } from '@playwright/test'

/**
 * Network-layer mock of the Laravel public API (docs/api/PUBLIC_API_V1.md). Bodies follow the
 * documented shapes for both locales and pass the runtime validators in `src/lib/api.ts`.
 */
export type Locale = 'es' | 'en'
export type Region = 'experiences' | 'work-cases' | 'projects' | 'technologies'
export type Scenario = 'full' | 'zeroProjects' | 'regionFailure' | 'structuralFailure' | 'slow'

export type ScenarioOptions = {
  /** `regionFailure`: which regional collection answers 503. */
  region?: Region
  /** `structuralFailure`: which structural document answers 503. */
  structural?: 'profile' | 'site'
  /** `slow`: hold only the four regional collections (structural content answers at once). */
  slowOnly?: 'regions'
}

export const REGIONS: readonly Region[] = ['experiences', 'work-cases', 'projects', 'technologies']

type Tech = { key: string; name: string; category: 'backend' | 'data' | 'integration' | 'collaboration' }

const TECHS: Tech[] = [
  { key: 'php', name: 'PHP', category: 'backend' },
  { key: 'laravel', name: 'Laravel', category: 'backend' },
  { key: 'mysql', name: 'MySQL', category: 'data' },
  { key: 'rest', name: 'REST APIs', category: 'integration' },
  { key: 'git', name: 'Git', category: 'collaboration' },
]

/** The mock values specs assert against (links, CV, headings). */
export function mockSite(locale: Locale) {
  const es = locale === 'es'
  return {
    projects_empty_message: es ? 'Pronto habrá nuevos proyectos.' : 'New projects are coming soon.',
    contact_intro: es ? 'Conversemos sobre tu próximo sistema.' : 'Let us talk about your next system.',
    technology_groups: [
      { key: 'backend', label: es ? 'Backend' : 'Backend' },
      { key: 'data', label: es ? 'Datos' : 'Data' },
      { key: 'integration', label: es ? 'Integración' : 'Integration' },
      { key: 'collaboration', label: es ? 'Colaboración' : 'Collaboration' },
    ],
    professional_links: [
      { key: 'linkedin', label: 'LinkedIn', href: `https://www.linkedin.com/in/mock-profile-${locale}` },
      { key: 'github', label: 'GitHub', href: `https://github.com/mock-user-${locale}` },
      { key: 'email', label: es ? 'Correo' : 'Email', href: `mailto:mock-${locale}@example.test` },
    ],
    work_principles: [{ key: 'clarity', statement: es ? 'Primero entender el problema.' : 'Understand the problem first.' }],
    education: [
      {
        key: 'degree',
        institution: es ? 'Instituto de Prueba' : 'Test Institute',
        program: es ? 'Tecnicatura de prueba' : 'Test programme',
        detail: null,
        start_year: 2020,
        end_year: 2023,
      },
    ],
    languages: [
      { key: 'es', name: es ? 'Español' : 'Spanish', level: 'native' },
      { key: 'en', name: es ? 'Inglés' : 'English', level: 'b2' },
    ],
    cv: { url: `/cv/luciano-gonzalez-${locale}.pdf`, label: es ? 'Descargar CV' : 'Download CV' },
  }
}

export function mockProfile(locale: Locale) {
  const es = locale === 'es'
  return {
    name: es ? 'Nombre Prueba' : 'Test Name',
    location: es ? 'Ciudad de Prueba' : 'Test City',
    work_modes: ['remote', 'hybrid'],
    headline: es ? 'Desarrollador backend de prueba' : 'Test backend developer',
    short_summary: es ? 'Resumen de prueba del perfil.' : 'Test profile summary.',
    introduction: es ? 'Introducción de prueba.' : 'Test introduction.',
    availability: es ? 'Disponible para nuevos desafíos' : 'Available for new challenges',
    statement: es
      ? { lead: 'Construyo', emphasis: 'backends', tail: 'que se sostienen.' }
      : { lead: 'I build', emphasis: 'backends', tail: 'that hold up.' },
    closing: es ? { line_one: 'Hablemos de', line_two: 'tu sistema' } : { line_one: 'Let us talk about', line_two: 'your system' },
    cta: es ? 'Contactar' : 'Get in touch',
    photo: { url: '/storage/profile/photo.png', alt: es ? 'Retrato de prueba' : 'Test portrait' },
  }
}

function project(locale: Locale, key: string, kind: 'client' | 'personal') {
  const es = locale === 'es'
  return {
    key,
    kind,
    client_name: kind === 'client' ? (es ? 'Cliente anónimo' : 'Anonymous client') : null,
    title: `${es ? 'Proyecto' : 'Project'} ${key}`,
    role: es ? 'Backend' : 'Backend',
    status: 'in_production',
    summary: es ? 'Resumen del proyecto.' : 'Project summary.',
    problem: es ? 'Problema del proyecto.' : 'Project problem.',
    solution: es ? 'Solución del proyecto.' : 'Project solution.',
    result: es ? 'Resultado del proyecto.' : 'Project result.',
    featured: kind === 'client',
    images: [{ url: `/storage/projects/${key}.png`, alt: `${key} screenshot` }],
    demo_url: `https://demo.example.test/${key}`,
    repository_url: `https://git.example.test/${key}`,
    technologies: TECHS.slice(0, 2),
  }
}

export function mockRegion(locale: Locale, region: Region, emptyProjects = false): unknown[] {
  const es = locale === 'es'
  switch (region) {
    case 'technologies':
      return TECHS
    case 'experiences':
      return [
        {
          key: 'exp-1',
          organization: es ? 'Organización de Prueba' : 'Test Organisation',
          role: es ? 'Desarrollador Backend' : 'Backend Developer',
          start: '2022-03',
          end: null,
          summary: es ? 'Resumen de experiencia.' : 'Experience summary.',
          highlights: [es ? 'Mantenimiento de sistemas en producción.' : 'Maintained production systems.'],
          technologies: TECHS.slice(0, 3),
        },
      ]
    case 'work-cases':
      return [
        {
          key: 'case-1',
          experience_key: 'exp-1',
          title: es ? 'Caso de prueba' : 'Test case',
          context: es ? 'Contexto del caso.' : 'Case context.',
          problem: es ? 'Problema del caso.' : 'Case problem.',
          contribution: es ? 'Aporte del caso.' : 'Case contribution.',
          technical_approach: es ? 'Enfoque del caso.' : 'Case approach.',
          outcome: es ? 'Resultado del caso.' : 'Case outcome.',
          technologies: TECHS.slice(0, 2),
        },
      ]
    case 'projects':
      return emptyProjects ? [] : [project(locale, 'alpha', 'client'), project(locale, 'beta', 'personal')]
  }
}

// 1x1 transparent PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n')

const envelopeError = (status: number) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify({ error: { code: 'content_temporarily_unavailable', message: 'Public content is temporarily unavailable. Please try again later.', details: {} } }),
})

export type ApiMock = {
  /** Switches the scenario for requests made from now on (e.g. before clicking Retry). */
  use: (scenario: Scenario, options?: ScenarioOptions) => void
  /** `slow`: lets every held API response through. */
  release: () => void
  /** Paths of API requests answered so far, in order. */
  readonly requests: string[]
}

/**
 * Installs the mock. `slow` holds every `/api/v1/**` response until `release()` is called, which
 * keeps loading-state assertions deterministic (no timers).
 */
export async function mockApi(page: Page, scenario: Scenario = 'full', options: ScenarioOptions = {}): Promise<ApiMock> {
  let current = scenario
  let currentOptions = options
  let gate: Promise<void> = Promise.resolve()
  let open = () => {}
  const requests: string[] = []

  const hold = () => {
    gate = new Promise<void>((resolve) => {
      open = resolve
    })
  }
  if (scenario === 'slow') hold()

  await page.route('**/api/v1/**', async (route: Route) => {
    const url = new URL(route.request().url())
    const [, , , locale, resource] = url.pathname.split('/')
    requests.push(url.pathname)

    if (current === 'slow' && (currentOptions.slowOnly !== 'regions' || REGIONS.includes(resource as Region))) await gate

    if ((locale !== 'es' && locale !== 'en') || resource === undefined) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not_found', message: 'The requested API resource was not found.', details: {} } }) })
      return
    }

    if (current === 'structuralFailure' && resource === (currentOptions.structural ?? 'profile')) {
      await route.fulfill(envelopeError(503))
      return
    }
    if (current === 'regionFailure' && resource === currentOptions.region) {
      await route.fulfill(envelopeError(503))
      return
    }

    let data: unknown
    if (resource === 'profile') data = mockProfile(locale)
    else if (resource === 'site') data = mockSite(locale)
    else data = mockRegion(locale, resource as Region, current === 'zeroProjects')

    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })

  await page.route('**/storage/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }))
  await page.route('**/cv/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: PDF }))
  // Analytics stays off: a response that does not carry a valid Umami config disables the tracker.
  await page.route('**/runtime-config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }))

  return {
    use(next, nextOptions = {}) {
      const wasSlow = current === 'slow'
      current = next
      currentOptions = nextOptions
      if (next === 'slow' && !wasSlow) hold()
    },
    release: () => open(),
    requests,
  }
}
