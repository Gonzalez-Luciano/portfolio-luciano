// Collects the local asset paths a built HTML shell depends on.
const ORIGIN = 'https://lucianogonzalez.dev'
const ROUTES = new Set(['/', '/en'])

const normalize = (value) => {
  let path = value.trim()
  if (path.startsWith(`${ORIGIN}/`)) path = path.slice(ORIGIN.length)
  if (!path.startsWith('/') || path.startsWith('//')) return null
  path = path.split(/[?#]/)[0]
  return ROUTES.has(path) ? null : path
}

export function collectShellAssetPaths(html) {
  const paths = new Set()
  for (const match of html.matchAll(/\b(?:src|href|content)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const path = normalize((match[1] ?? match[2]).replaceAll('&amp;', '&'))
    if (path) paths.add(path)
  }
  return [...paths]
}

export function findMissingAssets(html, exists) {
  return collectShellAssetPaths(html).filter((path) => !exists(path))
}
