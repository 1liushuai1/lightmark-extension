# 项目规则

## Git 提交与推送规范

本项目所有 git 提交必须遵循 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/) 规范：

```
<type>(<scope>): <描述>
```

- `type` 用**小写英文**，`scope` 可选、放在括号里
- `<描述>` 用**中文**、简洁说明"做了什么"
- 一次提交只做一件事，不要把无关改动混在一起

### type 取值

| type | 用途 |
| --- | --- |
| `feat` | 新功能 |
| `fix` | 修复 bug |
| `docs` | 文档（README、注释等） |
| `style` | 格式调整，不影响逻辑 |
| `refactor` | 重构，不改变外部行为 |
| `perf` | 性能优化 |
| `test` | 测试相关 |
| `build` | 构建、依赖变更 |
| `ci` | CI/CD 配置 |
| `chore` | 杂项（如 `.gitignore`、配置调整） |
| `revert` | 回滚之前的提交 |

### 示例

```
feat(sidepanel): 支持拖拽排序收藏卡片
fix: 修复重复收藏同一网址未提示的问题
docs: 补充权限用途说明
refactor: 抽取收藏卡片的渲染函数
```

### 其他约定

- 破坏性变更：在 type 后加 `!`（如 `feat!: ...`），并在提交正文说明 `BREAKING CHANGE:`
- 推送前确认工作区状态干净（`git status`），远程地址为 `origin`（GitHub: `1liushuai1/lightmark-extension`），主分支为 `main`
- 仍然遵循默认原则：**只在用户明确要求时才提交/推送**
