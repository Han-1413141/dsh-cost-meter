import { createConsoleSession } from './console-session.js'
import { readScnetBrowser } from './scnet-browser.js'

const messages = {
  login: ['SCNet 登录已失效，请重新登录。', 'The SCNet session expired. Sign in again.'],
  inactive: ['SCNet 未返回生效中的 Token Plan，请核对登录账号和订阅日期。', 'No active SCNet Token Plan. Check the account and subscription dates.'],
  unavailable: ['未能读取 SCNet 账号用量，请稍后重试或在官网核对。', 'SCNet usage is unavailable. Retry or check the console.'],
  browser: ['无法打开专用浏览器。请在运行 DSH 的电脑上使用 Edge 或 Chrome，或在官网查看用量。', 'Cannot open the dedicated browser. Use Edge or Chrome on the DSH computer or check the SCNet website.'],
  closed: ['登录窗口已关闭，尚未读取用量。', 'The sign-in window closed before usage was available.'],
  timeout: ['等待 SCNet 登录超时，请重新登录。', 'SCNet sign-in timed out. Try again.'],
  cleanup: ['请关闭 SCNet 专用窗口后重试断开连接。', 'Close the dedicated SCNet window and retry disconnecting.'],
}
export function scnetWebMessage(code, locale) {
  return messages[code]?.[locale === 'en' ? 1 : 0] ?? ''
}

export function createScnetWeb(base, scope, read = readScnetBrowser) {
  return createConsoleSession(base, scope, 'scnet', read)
}
