    // 将十进制金额、汇率拆成整数和十次幂。换算后只舍入一次，避免 1.005 × 7 显示为 7.03。
    function planDecimalParts(value) {
      const [mantissa, exponent = '0'] = String(value).split(/e/i)
      const [whole, fraction = ''] = mantissa.split('.')
      return [BigInt(whole + fraction), Number(exponent) - fraction.length]
    }

    function planAmountText(amount, digits, grouped, from = 1, to = 1) {
      const [value, power] = planDecimalParts(amount)
      const [source, sourcePower] = planDecimalParts(from)
      const [target, targetPower] = planDecimalParts(to)
      const shift = power + targetPower - sourcePower + digits
      const numerator = (value < 0n ? -value : value) * target * 10n ** BigInt(Math.max(0, shift))
      const denominator = source * 10n ** BigInt(Math.max(0, -shift))
      const rounded = (numerator + denominator / 2n) / denominator
      const text = String(rounded).padStart(digits + 1, '0')
      const point = text.length - digits
      const whole = text.slice(0, point)
      return (value < 0n && rounded ? '-' : '') + (grouped ? whole.replace(/\B(?=(\d{3})+$)/g, ',') : whole)
        + (digits ? '.' + text.slice(point) : '')
    }

    // 按实际界面语言切换，包括跟随宿主和繁体中文。未取得两端汇率时保留原币种。
    function balanceTarget(config, source, choice) {
      if (choice == null || choice === 'auto') choice = localeCode(config).startsWith('zh') ? 'CNY' : 'native'
      const target = choice === 'display' ? config?.currency : choice
      const rates = config?.fxRates
      const valid = code => Number.isFinite(rates?.[code]) && rates[code] > 0
      return target !== source && valid(source) && valid(target) ? target : source
    }

    function balanceDigits(config, setting) {
      const digits = setting === 'configured' ? config.decimals : setting
      return Number.isInteger(digits) && digits >= 0 && digits <= 10 ? digits : 2
    }

    function balanceAmount(value, config, source, choice, digits, unit, grouped) {
      const code = balanceTarget(config, source, choice)
      const prefix = code === source && unit && !(source === 'CNY' && (choice === 'auto' || choice === 'CNY'))
        ? unit : balanceSymbolOf(config, code)
      const rates = code === source ? null : config.fxRates
      return prefix + planAmountText(value, digits, grouped, rates?.[source], rates?.[code])
    }

    function formatBalanceMoney(value, config, currency) {
      if (!Number.isFinite(value)) return '—'
      return balanceAmount(value, config, currency?.toUpperCase() ?? '', config?.balance?.currency,
        balanceDigits(config, config?.balance?.decimals))
    }

    function planMoney(value, config, source, unit, grouped) {
      const choice = config?.planBalanceCurrency ?? 'auto'
      return balanceAmount(value, config, source, choice === 'balance' ? config?.balance?.currency : choice,
        balanceDigits(config, config?.planBalanceDecimals), unit, grouped)
    }

    // 阿里云说明还包含券数、到期日期或查询失败原因。只替换这两个已知字段。
    function balanceMessage(custom, config, entry) {
      if (entry?.adapter !== 'aliyun' || !custom?.message || !Number.isFinite(custom.cashRemaining)) return custom?.message
      return custom.message.replace(/(资金账户 |fund account |代金券 |coupons )[¥$€]?-?\d+\.\d{2}/g, (raw, label) => {
        const value = /账户|account/.test(label) ? custom.cashRemaining : custom.couponBalance
        return Number.isFinite(value) ? label + formatCustomBalanceMoney(value, config, custom, entry) : raw
      })
    }

    const moneyUnit = unit => Object.hasOwn(BALANCE_CURRENCY_SYMBOLS, unit)
    function gatewayMoney(win) {
      if (win.creditRemaining != null) return moneyUnit(win.unit) ? [win.unit, win.creditRemaining] : null
      // JSON 小额数值可能以指数形式写入 reading。只向十进制计算传递有限 Number。
      if (moneyUnit(win.unit) && /^-?\d+(\.\d+)?e[+-]?\d{1,3}$/i.test(win.reading) && Number.isFinite(Number(win.reading))) {
        return [win.unit, Number(win.reading)]
      }
      const match = /^([¥￥$€]|[A-Z]{3})?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)$/.exec(win.reading?.trim() ?? '')
      if (!match) return null
      const code = ({ '¥': 'CNY', '￥': 'CNY', '$': 'USD', '€': 'EUR' })[match[1]] ?? match[1] ?? win.unit
      return moneyUnit(code) && (!win.unit || code === win.unit) ? [code, match[2].replaceAll(',', '')] : null
    }

    const creditUnit = unit => /^(credits?|积分)$/i.test(unit)
    const creditText = raw => {
      const text = planAmountText(raw.replaceAll(',', ''), 2, raw.includes(','))
      return text === '0.00' && /[1-9]/.test(raw) ? '<0.01' : text
    }
    // A raw balance or credit count may arrive as text. Restrict replacements
    // to known units so dates, request counts and provider messages stay intact.
    function gatewayReading(win) {
      const raw = win.reading
      if (typeof raw !== 'string') return raw
      const match = /^(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?: ([A-Z]{3}|credits?|积分)(?: left)?)?$/i.exec(raw)
      if (!match) return raw
      const unit = match[2] || win.unit || win.scope
      if (!creditUnit(unit) && !moneyUnit(unit) && unit !== 'balance' && win.id !== 'account-credits') return raw
      return creditText(match[1]) + raw.slice(match[1].length)
    }
    function gatewayCredits(account, source, config, t) {
      const c = account.credits
      if (c == null) return null
      const windows = account.windows ?? []
      const money = moneyUnit(c.unit)
      if (!money) {
        if (source.type === 'magpie' && windows.some(w => w.creditRemaining != null)) return null
        if (c.unit && !creditUnit(c.unit)) return c
      } else if (windows.some(w => {
        const amount = gatewayMoney(w)
        return amount?.[0] === c.unit && Number(amount[1]) === c.remaining && (c.limit == null || c.limit === w.creditLimit)
      })) return null
      const amount = n => n == null ? null : money ? planMoney(n, config, c.unit) : planAmountText(n, 2)
      const row = x => ({ ...x, remaining: amount(x.remaining), used: amount(x.used), limit: amount(x.limit) })
      return { ...row(c), ...(money ? { unit: t('balance'), money } : {}), packages: c.packages?.map(row) }
    }

    function gatewayWindowReading(win, direction, t, display, config) {
      if (display === 'percent' && Number.isFinite(win.percent)) return null
      if (display === 'remaining' || display === 'used') direction = display
      const money = gatewayMoney(win)
      if (win.creditRemaining == null) return money ? planMoney(money[1], config, money[0]) : gatewayReading(win)
      const remaining = direction === 'remaining' || win.creditUsed == null
      const format = value => money ? planMoney(value, config, money[0])
        : value.toLocaleString(undefined, { minimumFractionDigits: creditUnit(win.unit || win.scope) || (!win.unit && win.id === 'account-credits') ? 2 : 0, maximumFractionDigits: 2 })
      const pair = format(remaining ? win.creditRemaining : win.creditUsed)
        + (win.creditLimit == null ? '' : ' / ' + format(win.creditLimit))
      return t(remaining ? 'customBalanceRemaining' : 'quotaCreditsUsed', { amount: pair })
    }

    function gatewayWindowLabel(win, t) {
      return moneyUnit(win.unit) && win.label === win.unit ? t('balance') : win.label
    }

    // 只格式化已知金额窗口，不把积分、百分比或状态文字当成钱。
    function planBalanceWindow(provider, name, win, config) {
      if (!provider || typeof win?.text !== 'string' || win.percent != null) return win
      if ((provider === 'workbuddy' || provider === 'trae') && name === 'balance' && /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(win.text)) {
        return { ...win, text: creditText(win.text) }
      }
      if (provider === 'qwen' || provider === 'scnet' || provider === 'baidu-coding') {
        const text = win.text.replace(/(^| )((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?= (?:\/ [\d,.]+ )?(?:credits?\b|积分))/gi,
          (_, before, raw) => before + creditText(raw))
        return { ...win, text }
      }
      const monetary = name === 'balance'
        || (provider === 'ollama-cloud' && ['included_balance', 'purchased_balance'].includes(name))
        || (provider === 'tokenplus' && ['tokenPlusCash', 'tokenPlusVouchers', 'tokenPlusEstimate', 'usage'].includes(name))
        || (provider === 'commandcode' && name === 'monthly')
      if (!monetary) return win
      // MiMo 有时仅提供 cashBalance，币种未知时允许调整精度，不猜币种。
      if (provider === 'mimo' && Number.isFinite(win.amounts?.[0]) && /^\d+(?:\.\d+)?$/.test(win.text)) {
        return { ...win, text: planAmountText(win.amounts[0], balanceDigits(config, config?.planBalanceDecimals), false), monetary: true }
      }
      // Ollama 和 TokenPlus 可同时给出剩余与总额。优先用未舍入的余额计算显示比例。
      let matched = false
      let text = win.text.replace(/(^| \/ |^余额 )([¥￥$]|[A-Z]{3} )(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?=$| \/ | · )/g,
        (original, label, unit, raw) => {
          const source = unit === '$' ? 'USD' : unit === '¥' || unit === '￥' ? 'CNY' : unit.trim()
          if (!BALANCE_CURRENCY_SYMBOLS[source]) return original
          const exact = win.amounts?.[label === ' / ' ? 1 : 0]
          const amount = Number.isFinite(exact) ? exact : raw.replaceAll(',', '')
          matched = true
          return label + planMoney(amount, config, source, unit, provider === 'tokenplus')
        })
      if (provider === 'tokenplus' && name === 'tokenPlusEstimate') {
        const [left, total] = win.amounts ?? []
        text = text.replace(/[\d.]+%$/, pct => quotaPercent(total > 0 && Number.isFinite(left) ? left / total * 100 : parseFloat(pct)))
      }
      return matched ? { ...win, text, monetary: true } : win
    }
