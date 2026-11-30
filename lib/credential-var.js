/**
 * `{{VAR}}` 凭据占位符的统一读取与替换。
 *
 * 余额查询(请求头/请求体)与声明式自动重登(登录请求体)都要把占位符换成真实
 * 凭据,且都必须按「DSH 凭据库优先、环境变量兜底」取值。此前这套逻辑只存在于
 * custom-balance.js 内部,重登逻辑再抄一份会出现两套取值口径,故抽到这里。
 *
 * 本模块只依赖 DSH 凭据包,不依赖任何本地模块,不会引入 ESM 环。
 */
import { credentialRef } from '@deepseek-ai/dsh-credentials'

/** 占位符语法：`{{ NAME }}`，名称限标识符字符。 */
export const CREDENTIAL_PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g

/** 取出字符串里出现的全部占位符名(去重保序)。 */
export function placeholderNames(value) {
  if (typeof value !== 'string') return []
  return [...new Set([...value.matchAll(CREDENTIAL_PLACEHOLDER)].map(match => match[1]))]
}

/**
 * 读取一个凭据变量:DSH 凭据库优先,环境变量兜底;都没有时返回空串。
 * 读取失败(凭据服务不可用)按「未配置」处理,交由调用方决定是否报错。
 * @param {import('cordis').Context} ctx
 * @param {string} name
 */
export async function readCredentialVar(ctx, name) {
  const credentials = ctx?.get?.('credentials')
  if (credentials !== undefined) {
    try {
      const hit = await credentials.resolve(credentialRef(name))
      if (typeof hit?.value === 'string' && hit.value.length > 0) return hit.value
    } catch {
      // 凭据库不可用时回落到环境变量。
    }
  }
  return String(process.env[name] ?? '').trim()
}

/**
 * 把模板里的占位符换成凭据值。用函数替换而非字符串替换:凭据若含 `$$`、`$&`
 * 等 String.replace 特殊模式会被错误展开,密钥内容被破坏。
 * @param {string} value
 * @param {import('cordis').Context} ctx
 * @param {{ forbidden?: string, forbiddenMessage?: string, overrides?: Map<string, string> }} [options]
 *   forbidden:禁止在该场景使用的变量名;forbiddenMessage:命中时的报错文案
 *   (由调用方给出,避免本模块反向依赖具体余额模块);overrides:本次请求临时替换的值
 *   (自动重登刚换到的新会话,尚未写回凭据库时用)
 */
export async function substituteCredentials(value, ctx, { forbidden, forbiddenMessage, overrides } = {}) {
  let out = value
  for (const name of placeholderNames(value)) {
    if (forbidden !== undefined && name.toUpperCase() === forbidden) {
      throw new Error(forbiddenMessage ?? `The ${forbidden} credential is reserved and cannot be used here`)
    }
    const resolved = overrides?.has(name) === true ? overrides.get(name) : await readCredentialVar(ctx, name)
    out = out.replace(new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`, 'g'), () => resolved)
  }
  return out
}
