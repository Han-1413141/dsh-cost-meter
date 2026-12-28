function PeakTimeZoneControl({ config, onChange, locale }) {
  const en = uiMode(locale), zone = peakTimeZone(config)
  return el('label', { className: 'cm-field', 'data-display-option': 'peak-timezone' },
    el('span', null, uiText(en, '峰谷显示时区', 'Peak display timezone')),
    el('select', { className: 'cm-input', value: config.peakTimeZone ?? 'auto', onChange: event => onChange(event.target.value),
      'aria-label': uiText(en, '峰谷显示时区', 'Peak display timezone') },
      el('option', { value: 'auto' }, (uiText(en, '跟随系统 · ', 'System timezone · ')) + peakTimeZone({})),
      ...peakTimeZoneOptions(config).map(value => el('option', { key: value, value }, value))),
    el('span', { className: 'cm-hint' }, (uiText(en, '当前显示：', 'Displaying in ')) + zone + (uiText(en, '。自动处理夏令时，厂商计费时段保持不变。', '. Daylight saving adjusts automatically. Provider billing periods stay unchanged.'))))
}
