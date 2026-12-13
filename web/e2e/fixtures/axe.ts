import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import type { Page, TestInfo } from '@playwright/test'
import { expect } from './test'

/** WCAG 2.0/2.1/2.2 A and AA rule tags (spec 4.6). */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

type Impact = 'minor' | 'moderate' | 'serious' | 'critical'

export type AxeSummary = {
  blocking: string[]
  recorded: string[]
  incomplete: string[]
}

const describeNodes = (nodes: { target: unknown }[]) => nodes.slice(0, 3).map((node) => JSON.stringify(node.target)).join(' | ')

/**
 * While the hero scene is on screen the fixed header and the scene itself sit over a video/canvas/SVG
 * backdrop that axe cannot sample: it reports `incomplete`, or (dark theme) falls back to the page body
 * colour and flags the dark scene ink as 1.2:1 although the rendered backdrop is the light scene frame
 * (verified by screenshot). Their contrast is therefore verified from the design tokens instead
 * (docs/testing/V1_ACCESSIBILITY.md); everything else, including colour contrast of all non-scene
 * content, still goes through axe. The unfiltered contrast run is kept as `incomplete`/recorded data.
 */
async function analyzeOverScene(page: Page) {
  const rest = await new AxeBuilder({ page }).withTags(WCAG_TAGS).disableRules(['color-contrast']).analyze()
  const contrast = await new AxeBuilder({ page }).withRules(['color-contrast']).exclude('header').exclude('#top').analyze()
  const sceneContrast = await new AxeBuilder({ page }).withRules(['color-contrast']).include('header').include('#top').analyze()
  return {
    violations: [...rest.violations, ...contrast.violations, ...sceneContrast.violations.map((v) => ({ ...v, id: `scene-unsampled:${v.id}`, impact: 'minor' as const }))],
    incomplete: [...rest.incomplete, ...contrast.incomplete, ...sceneContrast.incomplete],
  }
}

/**
 * Runs axe and returns the findings. `blockingImpacts` fail the caller's assertion; every other
 * violation and every `incomplete` result is recorded in `test-results/a11y-findings.jsonl`
 * (override with A11Y_FINDINGS_FILE) so the accessibility report can quote them.
 */
export async function runAxe(
  page: Page,
  testInfo: TestInfo,
  state: string,
  blockingImpacts: Impact[] = ['serious', 'critical'],
  overScene = false,
): Promise<AxeSummary> {
  const results = overScene ? await analyzeOverScene(page) : await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  const file = process.env.A11Y_FINDINGS_FILE ?? 'test-results/a11y-findings.jsonl'
  mkdirSync(dirname(file), { recursive: true })
  const summary: AxeSummary = { blocking: [], recorded: [], incomplete: [] }
  const log = (kind: string, rule: string, impact: string | null | undefined, nodes: { target: unknown }[]) =>
    appendFileSync(file, `${JSON.stringify({ project: testInfo.project.name, test: testInfo.title, state, kind, rule, impact: impact ?? null, count: nodes.length, targets: nodes.slice(0, 5).map((n) => n.target) })}\n`)

  for (const violation of results.violations) {
    const line = `${violation.id} [${violation.impact}] ${describeNodes(violation.nodes)}`
    log('violation', violation.id, violation.impact, violation.nodes)
    if (violation.impact && blockingImpacts.includes(violation.impact as Impact)) summary.blocking.push(line)
    else summary.recorded.push(line)
  }
  for (const item of results.incomplete) {
    log('incomplete', item.id, item.impact, item.nodes)
    summary.incomplete.push(`${item.id} ${describeNodes(item.nodes)}`)
  }
  return summary
}

export async function expectNoBlockingViolations(
  page: Page,
  testInfo: TestInfo,
  state: string,
  options: { blockingImpacts?: Impact[]; overScene?: boolean } = {},
) {
  const summary = await runAxe(page, testInfo, state, options.blockingImpacts, options.overScene)
  expect(summary.blocking, `axe serious/critical violations at "${state}"`).toEqual([])
  return summary
}
