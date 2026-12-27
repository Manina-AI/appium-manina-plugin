# appium-manina-plugin

English | [简体中文](README.zh-CN.md)

**[Try Manina-4B in browser → manina.ai/llm](https://manina.ai/llm?utm_source=github&utm_medium=readme&utm_content=appium-manina-plugin)**

Find iOS and Android elements in Appium by describing them in plain language:

```python
driver.find_element("-manina", "blue Login button").click()
```

No IDs, no XPath, no accessibility labels. The plugin takes a screenshot, asks the [Manina](https://manina.ai/llm?ref=gh-appium-plugin) phone-use model where the element is, and taps it. It keeps working when an app redesign renames IDs, on screens with no element tree (games, Flutter and Unity canvases, WebViews, maps, camera views), and with the same description on iOS and Android.

- 100~300 ms per locate on the server; $0.30 per 1,000 calls, errors free.
- Works with any Appium driver that can take a screenshot and perform W3C actions (XCUITest, UiAutomator2, Espresso).
- Screenshots on paid calls are not kept.

**Try the model in your browser:** [Manina Playground](https://manina.ai/llm?ref=gh-appium-plugin), no install needed.

## Quickstart: locate an element in 5 lines

Get an API key at [manina.ai/llm](https://manina.ai/llm?utm_source=github&utm_medium=readme&utm_content=appium-manina-plugin), then send a screenshot and a plain-language target to `POST /v1/locate`:

```python
import base64, requests
img = base64.b64encode(open("screenshot.png", "rb").read()).decode()
r = requests.post("https://llm.manina.ai/v1/locate", json={"image": img, "text": "blue Login button"},
                  headers={"Authorization": "Bearer hsk_live_..."}).json()
print(r["point"] if r["on_screen"] else "not on screen")  # {'x': 1203, 'y': 330}
```

`point` is the tap point in the pixels of the screenshot you sent; don't tap when `on_screen` is `false`. $0.0003 per answered call, errors free, $0.10 signup credit. Full reference: [Locate API](https://manina.ai/docs/api-locate).

## Quick start

1. Install the plugin

   ```sh
   appium plugin install --source=npm appium-manina-plugin
   ```

2. Sign in (calls use prepaid credit, top-ups from $10; new accounts get $0.50 of free credit in the web Playground)

   ```sh
   npx appium-manina login
   ```

   This opens manina.ai in your browser. The session is shared with the [Manina CLI](https://github.com/Manina-AI/manina), so `manina auth login manina` works too. In CI, set `MANINA_API_KEY` to an API key from [manina.ai/account/api-keys](https://manina.ai/account/api-keys) instead.

3. Start Appium with the plugin

   ```sh
   appium --use-plugins=manina
   ```

4. Use the `-manina` strategy in your tests

## Examples

Python:

```python
el = driver.find_element("-manina", "Search field at the top")
el.send_keys("coffee")
driver.find_element("-manina", "first result in the list").click()
```

JavaScript (WebdriverIO protocol command):

```js
const el = await driver.findElement('-manina', 'Settings gear icon');
await driver.elementClick(el['element-6066-11e4-a52f-4f39-b6b6-58b63e7b5a10']);
```

Java and other clients: if your client only sends its built-in strategies, use the execute method below, which works from any client.

Any client that can send a custom strategy: use `-manina` with your description as the value. Elements support `click`, `sendKeys`, `getRect`, `getLocation`, `getSize`, `isDisplayed` and `getText` (returns the description).

One call that locates and taps:

```python
driver.execute_script("manina: tap", {"description": "Allow button in the permission dialog"})
hit = driver.execute_script("manina: locate", {"description": "cart icon"})  # point, rect, onScreen, scores
```

## Writing good descriptions

- Name what you see: `"blue Continue button"`, `"Settings gear icon top right"`.
- When two controls share a label, add a landmark: `"Home icon in the bottom navigation bar"`.
- Any language works: `"登录按钮"`.

If the element is not on screen, `find_element` raises `NoSuchElementError` (and `find_elements` returns an empty list), so your waits and retries work as usual.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `MANINA_API_KEY` | unset | Bill an API key (prepaid API credit). Unset: use the signed-in account. |
| `MANINA_MIN_PRESENT` | `0.5` | Threshold for "on screen". Raise it (0.6 to 0.7) where a wrong tap is costly. |
| `MANINA_CONFIG_DIR` | OS config dir + `/manina` | Where the shared sign-in is stored. |

`npx appium-manina status` shows which account or key is in use; `npx appium-manina logout` signs out.

## Speed

Measured 2026-12-06 from Asia to the Singapore API, Appium 3, signed in (an API key takes the same path and measured the same), p50 of 8 to 11 runs:

| Device and screen | Driver screenshot | Locate round trip | of which the model | Whole `find_element` |
| --- | --- | --- | --- | --- |
| Redmi Note 11 (Android 13), Calculator, MJPEG on | 10 ms | 540 ms | 104 ms | 554 ms |
| iPhone 15 (iOS), Calculator | 195 ms | 536 ms | 84 ms | 741 ms |

The model takes 100~300 ms; the rest is the driver's screenshot and the network. Signed in, the plugin sends your session token straight to the model API, the same way an API key is sent, so both run at the same speed. The plugin shrinks each screenshot to a 540 px wide JPEG before upload (about 30 to 115 KB instead of 1 to 2 MB). Without MJPEG, the Android driver's own PNG screenshot adds about 0.6 s (3.6 s on the MIUI home screen).

### Faster screenshots on Android: MJPEG

Most of a `find_element` on Android is the driver's own PNG screenshot. UiAutomator2 can instead stream the screen as MJPEG and answer screenshots from the latest frame. Add two capabilities:

```python
options.set_capability("appium:mjpegServerPort", 7810)
options.set_capability("appium:mjpegScreenshotUrl", "http://127.0.0.1:7810")
```

On the Redmi Calculator this took the screenshot from 639 ms to 10 ms and the whole `find_element` from 1,695 ms to 1,097 ms (p50, 6 runs), and the 9 x 6 = 54 check still passed. The frame can trail the screen by about 0.1 s, so keep waiting for the screen to settle after a tap as you would anyway. What is left is the network round trip to the API.

Real-device check on the Redmi: tapping C, 9, x, 6, = by description gave 54 on the Calculator; the Settings icon opened Settings; an absent element raised NoSuchElement; `manina: tap` worked.

## How it works

1. `find_element("-manina", text)` takes a screenshot through your driver.
2. The screenshot and text go to Manina's locate API, which returns the element's box in screenshot pixels and whether it is on screen.
3. The plugin converts pixels to the driver's tap coordinates (points on iOS, pixels on Android) and returns an element. `click` is a W3C touch tap at its center.

Every other locator strategy and command goes straight to your driver.

## FAQ

### How do I find an element in Appium without an ID, XPath or accessibility label?

Install this plugin and describe the element: `driver.find_element("-manina", "blue Login button")`. The plugin sends a screenshot to a vision model and returns the element's position, so it does not need the element tree at all.

### Does it work on screens with no usable element tree?

Yes. Games, canvases, maps, camera previews, WebViews and icon-only buttons are located from the screenshot. Where an ID or accessibility label exists and is stable, keep using it: it is faster and free.

### How is it different from Appium's `-image` locator or OpenCV template matching?

Template matching needs a reference image and breaks when size, theme or language change. Here you write a sentence, the same one on iOS and Android, and the model also reports whether the element is on screen at all.

### What does it cost, and are screenshots stored?

$0.30 per 1,000 locate calls, failed calls are free, and calls use prepaid credit (top-ups from $10; new accounts get $0.50 of free credit in the web Playground). Screenshots on paid calls are not kept. Try the model in your browser first: [Manina Playground](https://manina.ai/llm?ref=gh-appium-plugin).

### Which clients and drivers work?

Any Appium 3 driver that can take a screenshot and perform W3C actions (XCUITest, UiAutomator2, Espresso), from Python, Java, JavaScript, Ruby or C#. Clients that only send built-in strategies can use `manina: tap` and `manina: locate`.

## Links

- Model, Playground and pricing: [manina.ai/llm](https://manina.ai/llm?ref=gh-appium-plugin)
- Locate API reference: [manina.ai/docs/api-locate](https://manina.ai/docs/api-locate)
- Report a bad locate: pass the call's id to [`POST /v1/report`](https://manina.ai/docs/api-report)

MIT License.
