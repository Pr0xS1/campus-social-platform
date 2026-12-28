# GitHub 协作流程

仓库为 [Pr0xS1/campus-social-platform](https://github.com/Pr0xS1/campus-social-platform)。组长在仓库 **Settings → Collaborators** 中用 GitHub 用户名邀请组员，组员接受邀请后用自己的账号提交。角色对应关系确认后更新[需求与分工](team-plan.md)。

## 首次开始

每人将仓库克隆到自己的电脑。每项改动从最新 `main` 创建功能分支，以下是成员 A 的示例。B、C 按自己的任务选择分支名。

```bash
git clone https://github.com/Pr0xS1/campus-social-platform.git
cd campus-social-platform
git switch main
git pull --ff-only
git switch -c feat/home-social
```

## 提交与互审

1. 在 GitHub Issues 登记任务，记录负责人与验收条件。每人先提交自己的页面与样式，随后提交接口联调改动。
2. 每次提交围绕一项可说明的改动。推送功能分支后发起合并请求（Pull Request），写明改动、验证步骤、截图及接口变化，关联对应 Issue。
3. 请另一位同学审阅。A 的改动由 B 审，B 的改动由 C 审，C 的改动由 A 审。审阅通过后由组长或约定的合并人合入 `main`，保留成员的贡献记录。
4. 每次合并后，各成员用 `git switch main` 和 `git pull --ff-only` 同步。尚在开发的分支如需合入新变更，可在该功能分支执行 `git fetch origin` 和 `git merge origin/main`，解决冲突并自测后再推送。

## 多设备协作

- **写代码**时每人用自己的工作副本和分支。共同文件由负责同学先提交，其他人更新后再接入。
- **测功能**时使用同一个联调地址。服务部署在一台可被手机和电脑访问的环境，测试设备用不同账号登录。成员 A 负责首页和移动导航，B 负责表单与会话，C 负责发布、图片与详情的移动端体验。
- **留记录**时在合并请求中保留页面截图、测试结果和问题修复。个人报告使用自己的实现细节和提交记录。密钥、实际学号、数据库、上传内容和个人报告存放在各自本地。
