/** Local-only peak-period progress and scheduled pricing alerts. */
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.peak.js',
  factory: (require, defineStyles) => {
    const uiMode = locale => locale?.text ? locale : locale === 'en'
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    const sheet = defineStyles?.(() => css)
    const React = require('react')
    const { createElement: el, useState, useEffect, Fragment } = React
    const css = 'PEAK_STYLE_SOURCE'
    const PEAK_ALERT_PREVIEW_EVENT = 'cm-peak-alert-preview'
    let lastPeakNotifyAtMs = 0

    function mount(helpers) {
      const { peakView, peakPhaseAt, peakPhaseForConfig = (config, now) => peakPhaseAt(now, config.peakWindows, config.peakHolidays), peakConfigForState = state => state?.config, peakPeriodProgress, usePeakClock, phaseLabelKeys, countdownText, resolveLocale, makeT, Tooltip, FloatingCard } = helpers
      if (!sheet?.managed) {
        let style = document.getElementById('dsh-cost-meter-peak-style')
        if (!style) { style = document.createElement('style'); style.id = 'dsh-cost-meter-peak-style'; document.head.appendChild(style) }
        style.textContent = css
        sheet?.track(style)
      }
      /* PEAK_COMPONENT_SOURCE */
      /* PEAK_ALERT_SOURCE */

      return props => el(props.view === 'alert' ? PeakAlert : PeakProgress, props)
    }
    return { mount }
  },
})
