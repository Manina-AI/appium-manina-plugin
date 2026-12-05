# appium-manina-plugin

[English](README.md) | 简体中文

在 Appium 里用一句话描述来找 iOS 和 Android 元素：

```python
driver.find_element("-manina", "蓝色的登录按钮").click()
```

不用 ID，不用 XPath，也不用可访问性标签。插件先截一张图，让 [Manina](https://manina.ai/llm) 手机操作模型找出元素位置，再点击。App 改版换了 ID 照样能用；没有元素树的界面也能用，比如游戏、Flutter 和 Unity 画布、WebView、地图、相机预览；iOS 和 Android 用同一句描述。

- 服务端每次定位约 0.1 秒；每 1,000 次 $0.30，出错不收费。
- 适用于任何能截图、能执行 W3C 动作的 Appium driver（XCUITest、UiAutomator2、Espresso）。
- 付费调用不保留截图。

## 快速上手

1. 安装插件

   ```sh
   appium plugin install --source=npm appium-manina-plugin
   ```

2. 登录（新账户送 $1 免费额度）

   ```sh
   npx appium-manina login
   ```

   会在浏览器打开 manina.ai。登录状态和 [Manina CLI](https://github.com/Manina-AI/manina) 共用，所以用 `manina auth login manina` 登录也可以。CI 里改为设置 `MANINA_API_KEY`，key 在 [manina.ai/account/api-keys](https://manina.ai/account/api-keys) 创建。

3. 带插件启动 Appium

   ```sh
   appium --use-plugins=manina
   ```

4. 在测试里使用 `-manina` 定位方式

## 示例

Python：

```python
el = driver.find_element("-manina", "顶部的搜索框")
el.send_keys("coffee")
driver.find_element("-manina", "列表里的第一个结果").click()
```

JavaScript（WebdriverIO 协议命令）：

```js
const el = await driver.findElement('-manina', '设置齿轮图标');
await driver.elementClick(el['element-6066-11e4-a52f-4f39-b6b6-58b63e7b5a10']);
```

Java 等客户端：如果客户端只能发送内置定位方式，就用下面的 execute 方法，任何客户端都能用。

能发送自定义定位方式的客户端：定位方式填 `-manina`，值填描述。元素支持 `click`、`sendKeys`、`getRect`、`getLocation`、`getSize`、`isDisplayed` 和 `getText`（返回描述本身）。

一次调用完成定位和点击：

```python
driver.execute_script("manina: tap", {"description": "权限弹窗里的允许按钮"})
hit = driver.execute_script("manina: locate", {"description": "购物车图标"})  # 返回 point、rect、onScreen 和分数
```

## 怎么写描述

- 写你看到的：`"蓝色的继续按钮"`、`"右上角的设置齿轮"`。
- 两个控件文字相同时，加一个参照物：`"底部导航栏里的首页图标"`。
- 中文、英文都可以。

元素不在屏幕上时，`find_element` 抛出 `NoSuchElementError`，`find_elements` 返回空列表，原有的等待和重试逻辑照常工作。

## 设置

| 设置 | 默认值 | 含义 |
| --- | --- | --- |
| `MANINA_API_KEY` | 不设 | 用 API key 计费（预付 API 额度）。不设则用已登录的账户。 |
| `MANINA_MIN_PRESENT` | `0.5` | 判定「在屏幕上」的阈值。点错代价高的地方调到 0.6 到 0.7。 |
| `MANINA_CONFIG_DIR` | 系统配置目录 + `/manina` | 共用登录信息存放的位置。 |

`npx appium-manina status` 查看当前用的是哪个账户或 key，`npx appium-manina logout` 退出登录。

## 速度

2026-12-05 在生产环境实测，从亚洲连新加坡 API，Appium 3，取 10 轮中位数（iOS 7 轮）：

| 设备和界面 | 计费方式 | driver 截图 | 定位往返 | 其中模型 | 整个 `find_element` |
| --- | --- | --- | --- | --- | --- |
| Redmi Note 11（Android 13），计算器，开 MJPEG | API key | 12 ms | 531 ms | 103 ms | 553 ms |
| iPhone 15（iOS 27），计算器 | API key | 193 ms | 582 ms | 100 ms | 791 ms |
| Redmi Note 11，计算器，开 MJPEG | 登录账户 | 8 ms | 1,149 ms | 104 ms | 1,161 ms |
| iPhone 15，计算器 | 登录账户 | 193 ms | 957 ms | 101 ms | 1,149 ms |
| Redmi Note 11，计算器，不开 MJPEG | 测试环境账户 | 696 ms | 831 ms | 101 ms | 1,579 ms |
| Redmi Note 11，MIUI 桌面，不开 MJPEG | 测试环境账户 | 3,648 ms | 1,076 ms | 104 ms | 4,782 ms |

模型本身约 0.1 秒，其余是截图和网络。API key 直连模型 API，最快；登录账户先经过账户服务，目前每次多 0.4 到 0.6 秒。在意速度就用 API key，安卓再开 MJPEG。插件上传前把截图缩成 540 像素宽的 JPEG（约 55 到 115 KB，原图 1 到 2 MB），模拟器上往返从 2.4 秒降到 1.1 秒。MIUI 桌面不开 MJPEG 时慢，是因为 driver 自己在那里截图要 3.6 秒。

### 安卓截图提速：MJPEG

安卓上 `find_element` 的大头是 driver 自己截 PNG。UiAutomator2 可以把屏幕持续推成 MJPEG 视频流，截图直接取最新一帧。加两个 capability：

```python
options.set_capability("appium:mjpegServerPort", 7810)
options.set_capability("appium:mjpegScreenshotUrl", "http://127.0.0.1:7810")
```

Redmi 计算器上，截图从 639 ms 降到 10 ms，整个 `find_element` 从 1,695 ms 降到 1,097 ms（中位数，6 轮），9 x 6 = 54 照样通过。流里的画面可能比屏幕晚约 0.1 秒，点击后照常等界面稳定再找。剩下的时间是到 API 的网络往返。

真机验证：用描述依次点 C、9、×、6、=，Redmi 和 iPhone 15 的计算器都显示 54；Redmi 上点设置图标打开了设置；不存在的元素报 NoSuchElement；`manina: tap` 正常。

## 原理

1. `find_element("-manina", 描述)` 通过你的 driver 截一张图。
2. 截图和描述发给 Manina 的定位 API，返回元素在截图像素中的框，以及它是否在屏幕上。
3. 插件把像素换算成 driver 的点击坐标（iOS 是 point，Android 是像素），返回一个元素；`click` 就是在元素中心做一次 W3C 触摸点击。

其他定位方式和命令原样交给你的 driver。

## 链接

- 模型、Playground 和价格：[manina.ai/llm](https://manina.ai/llm)
- 定位 API 文档：[manina.ai/docs/api-locate](https://manina.ai/docs/api-locate)
- 报告定位错误：把调用的 id 传给 [`POST /v1/report`](https://manina.ai/docs/api-report)

MIT 许可证。
