// Mounted for model setup or an eligible quota's local status check. The UI never receives
// credential values, a raw settings section, or server diagnostics.
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.quota-models.js',
  factory: (require, defineStyles) => {
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    const { createElement: el, Fragment, useState, useEffect, useRef } = require('react')
    const QUOTA_MODEL_CATALOG = /* QUOTA_MODEL_CATALOG */ []
    /* QUOTA_MODEL_WIRE */

    const pkg = 'dsh-cost-meter', service = 'costMeter'
    const CONTRIBUTION = { package: pkg + '-quota-models', face: 'host', descriptors: [modelDescriptor(pkg, service)] }

    const providerPickerLogos = /* QUOTA_MODEL_LOGOS */ {}
    /* QUOTA_MODEL_PICKER */
    /* QUOTA_MODEL_PANEL */
    const css = modelPanelCss + providerPickerCss + /* QUOTA_MODEL_EXTRA_CSS */ ''
    const sheet = defineStyles?.(() => css)
    async function mount(ctx, _store, _locale, { mountRemote } = {}) {
      const unmount = await (mountRemote ? mountRemote(CONTRIBUTION) : ctx.get('remote').$mount(CONTRIBUTION))
      ctx.effect(() => () => unmount(), 'cost-meter: model access from quotas')
      const remote = ctx.get('remote:' + service) ?? ctx.get('remote.' + service)
      const request = async body => {
        try {
          const response = await remote.quotaModelAccess(body)
          if (response?.ok && validModelResult(response.value)) return response.value
        } catch { /* Transport diagnostics may contain a serialized request. */ }
        return { status: 'transport' }
      }
      return props => el(Fragment, null,
        !sheet?.managed && el('style', { ref: sheet?.ref() }, css),
        el(ModelPanel, { ...props, request }))
    }
    /* QUOTA_MODEL_CLIENT */
    return { mount, CONTRIBUTION }
  },
})
