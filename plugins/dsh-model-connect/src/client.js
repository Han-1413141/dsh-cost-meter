    const inject = ['remote', 'slots']
    async function apply(ctx) {
      const Panel = await mount(ctx)
      const slots = ctx.get('slots')
      const locale = () => ctx.get('locale')?.getSnapshot?.().active
        ?? (typeof navigator !== 'undefined' && navigator.language) ?? 'zh'
      const en = () => !/^zh(?:-|$)/i.test(locale())
      const state = { config: {} }, api = {}
      function Setup() {
        const [english, setEnglish] = useState(en)
        useEffect(() => ctx.get('locale')?.subscribe?.(() => setEnglish(en())), [])
        return el('div', { className: 'dsh-model-connect' }, el(Panel, { state, api, en: english }))
      }
      slots.inject('settings.section', () => slots.register({
        name: 'settings.section', id: 'model-connect', order: 29,
        label: en() ? 'Quick model setup' : '快捷接入模型',
      }, Setup))
      slots.inject('plugins.bundle.config', () => slots.register({
        name: 'plugins.bundle.config', key: pkg,
      }, Setup))
    }
