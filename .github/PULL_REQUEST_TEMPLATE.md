## 概述 · Summary

<!-- 用 1-3 句话说明:解决什么问题 / 实现什么功能,关联的 issue 编号(如 Closes #12)。 -->

## 贡献来源 · Credits

<!-- 由他人的 issue、讨论、复现或代码建议促成时，写明账号、链接及具体贡献，例如：感谢 @username 在 #123 中报告问题并提供复现步骤。仅关联 issue 不代替署名；没有外部贡献可删除本节，不虚构贡献。 -->

## 改动类型 · Type

- [ ] Bug 修复
- [ ] 新功能
- [ ] 文档 / 文案 / 翻译
- [ ] 重构 / 代码质量
- [ ] 其他:

## 改动点 · Changes

<!-- 逐条列出主要改动;涉及 UI 的请附截图或录屏(中英界面各一张更佳)。 -->

-

## 自检清单 · Checklist

- [ ] 已基于最新 `master`,且关联 issue 已讨论过(较大改动)
- [ ] 改动文件 `node --check` 通过
- [ ] `node test/verify.mjs` 全量回归通过
- [ ] 新增配置项:`applyConfigPatch` 校验 + `sanitizeConfig` 清洗 + `typert.host.js` `configSchema` 三处齐全
- [ ] 新增状态字段:已加入 `stateSchema`(拿不准就 `.optional()`)
- [ ] 新增 RPC:服务端 `typert.host.js` 与客户端 `CONTRIBUTION.descriptors` 双侧同步(verify.mjs 有对齐断言)
- [ ] 面向用户的文案:zh/en 双语齐全(客户端 `makeT` + 服务端 `SERVER_MESSAGES`)
- [ ] 新增默认端点在官方白名单内；MiniMax 自定义 origin 保持 HTTPS 校验、单域名回退及重定向拒绝
- [ ] 改到 `package.json` `files` 或发布范围:`npm pack --dry-run` 核对过产物
- [ ] 更新 [CHANGELOG.md](CHANGELOG.md)(`[Unreleased]` 段)
- [ ] 有新贡献者时，维护者已同步三个 README 的贡献者名单，含机器人，并运行 `npm run contributors:check`

> 以上清单对应 [CONTRIBUTING.md](CONTRIBUTING.md) 中「这个项目的几个坑」,逐项勾选可显著加快 review。
