# 鸣潮工具 · WuWaAnything

## 项目简介

- 一个本地运行的《鸣潮》资料与工具站。
- 使用 FastAPI 提供网页服务。
- 页面、静态资源和资料均保存在项目内，运行时不依赖外部网站。
- 用户数据使用独立 JSON 文件保存，不使用传统数据库。

## 启动服务

- 在项目根目录执行：

  ```sh
  docker compose up -d --build
  ```

- 首次使用时，可参考 `.env.example` 创建 `.env`，并按需修改 `PORT`。
- 查看服务状态：

  ```sh
  docker compose ps
  ```

## 使用说明

- 首次访问 `/session-access-key`，复制页面显示的浏览器 ID。

- 将该 ID 添加到对应用户文件的 `session_ids` 中：

  ```text
  save/users/<UID>/user.json
  ```

- 也可以使用配置脚本创建或更新用户存档：

  ```sh
  python scripts/configure-user.py -u <UID> -s <40位session_id>
  ```

  需要登记多个浏览器时重复使用 `-s/--session-id`。`save/example/` 提供分页面存档模板。

- 用户存档保存在 `save/users/`，成就资料和矩阵资料保存在 `data/`。

## 主要功能

- 成就浏览、完成状态同步和浏览器缓存。
- 终焉矩阵版本资料、敌人信息和激活效果展示。
- 三人配队创建、编辑、删除、排序、确认和体力校验。
- 共鸣者持有状态、等级、共鸣链数和武器阶数管理。
- 多个浏览器通过同一用户存档同步数据。
- 所有页面、接口和静态资源均执行访问登记校验。

游戏相关的图像和资产的版权和商标权归 Kuro Games 所有。
