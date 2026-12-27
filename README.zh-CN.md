# appium-manina-plugin

[English](README.md) | 简体中文

**[浏览器在线试玩 Manina-4B → manina.ai/llm](https://manina.ai/llm?utm_source=github&utm_medium=readme&utm_content=appium-manina-plugin)**

在 Appium 里用一句话描述来找 iOS 和 Android 元素：

```python
driver.find_element("-manina", "蓝色的登录按钮").click()
```

不用 ID，不用 XPath，也不用可访问性标签。插件先截一张图，让 [Manina](https://manina.ai/llm?ref=gh-appium-plugin) 手机操作模型找出元素位置，再点击。App 改版换了 ID 照样能用；没有元素树的界面也能用，比如游戏、Flutter 和 Unity 画布、WebView、地图、相机预览；iOS 和 Android 用同一句描述。

- 服务端每次定位 100~300 ms；每 1,000 次 $0.30，出错不收费。
- 适用于任何能截图、能执行 W3C 动作的 Appium driver（XCUITest、UiAutomator2、Espresso）。
- 付费调用不保留截图。

**先在浏览器里试模型：** [Manina Playground](https://manina.ai/llm?ref=gh-appium-plugin)，不用安装。

## 快速上手：5 行代码定位一个元素

先在 [manina.ai/llm](https://manina.ai/llm?utm_source=github&utm_medium=readme&utm_content=appium-manina-plugin) 拿一个 API key，再把截图和一句话描述的目标发给 `POST /v1/locate`：

```python
import base64, requests
img = base64.b64encode(open("screenshot.png", "rb").read()).decode()
r = requests.post("https://llm.manina.ai/v1/locate", json={"image": img, "text": "蓝色的登录按钮"},
                  headers={"Authorization": "Bearer hsk_live_..."}).json()
print(r["point"] if r["on_screen"] else "不在屏幕上")  # {'x': 1203, 'y': 330}
```

`point` 是点击位置，单位是你发送的截图的像素；`on_screen` 为 `false` 时不要点。每次成功应答 $0.0003，出错不收费，注册送 $0.10 额度。完整说明：[Locate API](https://manina.ai/zh/docs/api-locate)。

## 快速上手

1. 安装插件

   ```sh
   appium plugin install --source=npm appium-manina-plugin
   ```

2. 登录（调用使用预充值额度，$10 起充；网页 Playground 新账户送 $0.50 免费额度）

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

2026-12-06 实测，从亚洲连新加坡 API，Appium 3，登录状态（API key 走同一条路，实测一样快），每项 8 到 11 轮取中位数：

| 设备和界面 | driver 截图 | 定位往返 | 其中模型 | 整个 `find_element` |
| --- | --- | --- | --- | --- |
| Redmi Note 11（Android 13），计算器，开 MJPEG | 10 ms | 540 ms | 104 ms | 554 ms |
| iPhone 15（iOS），计算器 | 195 ms | 536 ms | 84 ms | 741 ms |

模型本身 100~300 ms，其余是 driver 截图和网络。登录状态下，插件把登录凭证直接发给模型 API，和 API key 的发法一样，所以两者一样快。插件上传前把截图缩成 540 像素宽的 JPEG（约 30 到 115 KB，原图 1 到 2 MB）。不开 MJPEG 时，安卓 driver 自己截 PNG 要多花约 0.6 秒（MIUI 桌面上要 3.6 秒）。

### 安卓截图提速：MJPEG

安卓上 `find_element` 的大头是 driver 自己截 PNG。UiAutomator2 可以把屏幕持续推成 MJPEG 视频流，截图直接取最新一帧。加两个 capability：

```python
options.set_capability("appium:mjpegServerPort", 7810)
options.set_capability("appium:mjpegScreenshotUrl", "http://127.0.0.1:7810")
```

Redmi 计算器上，截图从 639 ms 降到 10 ms，整个 `find_element` 从 1,695 ms 降到 1,097 ms（中位数，6 轮），9 x 6 = 54 照样通过。流里的画面可能比屏幕晚约 0.1 秒，点击后照常等界面稳定再找。剩下的时间是到 API 的网络往返。

Redmi 真机验证：用描述依次点 C、9、×、6、=，计算器显示 54；点设置图标打开了设置；不存在的元素报 NoSuchElement；`manina: tap` 正常。

## 原理

1. `find_element("-manina", 描述)` 通过你的 driver 截一张图。
2. 截图和描述发给 Manina 的定位 API，返回元素在截图像素中的框，以及它是否在屏幕上。
3. 插件把像素换算成 driver 的点击坐标（iOS 是 point，Android 是像素），返回一个元素；`click` 就是在元素中心做一次 W3C 触摸点击。

其他定位方式和命令原样交给你的 driver。

## 常见问题

### Appium 里没有 ID、XPath 和可访问性标签，怎么找元素？

装上这个插件，直接描述元素：`driver.find_element("-manina", "蓝色的登录按钮")`。插件把截图发给视觉模型，拿回元素位置，完全不依赖元素树。

### 没有可用元素树的界面能用吗？

能。游戏、画布、地图、相机预览、WebView 和纯图标按钮都按截图定位。ID 或可访问性标签稳定可用的地方继续用它们，更快也不花钱。

### 和 Appium 自带的 `-image` 定位、OpenCV 模板匹配有什么区别？

模板匹配要准备参考图，尺寸、主题、语言一变就失效。这里写一句话就行，iOS 和安卓用同一句，模型还会告诉你元素到底在不在屏幕上。

### 多少钱？截图会保存吗？

每 1,000 次定位 $0.30，失败的调用不收费，调用使用预充值额度（$10 起充；网页 Playground 新账户送 $0.50 免费额度）。付费调用的截图不保留。可以先在浏览器里试模型：[Manina Playground](https://manina.ai/llm?ref=gh-appium-plugin)。

### 支持哪些客户端和 driver？

任何能截图、能执行 W3C 动作的 Appium 3 driver（XCUITest、UiAutomator2、Espresso），Python、Java、JavaScript、Ruby、C# 都行。只能发内置策略的客户端用 `manina: tap` 和 `manina: locate`。

## 链接

- 模型、Playground 和价格：[manina.ai/llm](https://manina.ai/llm?ref=gh-appium-plugin)
- 定位 API 文档：[manina.ai/docs/api-locate](https://manina.ai/docs/api-locate)
- 报告定位错误：把调用的 id 传给 [`POST /v1/report`](https://manina.ai/docs/api-report)

MIT 许可证。
