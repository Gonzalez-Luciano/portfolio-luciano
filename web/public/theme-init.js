// Applies the saved or system theme before the first paint to avoid a flash.
// Loaded synchronously from <head> as a same-origin file so the Content-Security-Policy
// needs no inline-script exception. Keep it free of dependencies.
;(function () {
  var prefersDark = false
  try {
    prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch (error) {}
  var stored = null
  try {
    stored = window.localStorage.getItem('portfolio-theme')
  } catch (error) {}
  var theme = stored === 'light' || stored === 'dark' ? stored : prefersDark ? 'dark' : 'light'
  document.documentElement.setAttribute('data-theme', theme)
})()
