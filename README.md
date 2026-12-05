# appium-manina-plugin

English | [简体中文](README.zh-CN.md)

Find iOS and Android elements in Appium by describing them in plain language:

```python
driver.find_element("-manina", "blue Login button").click()
```

No IDs, no XPath, no accessibility labels. The plugin takes a screenshot, asks the [Manina](https://manina.ai/llm) phone-use model where the element is, and taps it. It keeps working when an app redesign renames IDs, on screens with no element tree (games, Flutter and Unity canvases, WebViews, maps, camera views), and with the same description on iOS and Android.

- About 0.1 s per locate on the server; $0.30 per 1,000 calls, errors free.
- Works with any Appium driver that can take a screenshot and perform W3C actions (XCUITest, UiAutomator2, Espresso).
- Screenshots on paid calls are not kept.

## Quick start

1. Install the plugin

   ```sh
   appium plugin install --source=npm appium-manina-plugin
   ```

2. Sign in (new accounts get $1 of free credit)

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

Measured 2026-12-05, Android emulator (1080x2400), Appium 3 + UiAutomator2, from Asia to the Singapore API, 10 runs:

| Step | p50 |
| --- | --- |
| Driver screenshot | 522 ms |
| Locate round trip (upload + model + answer) | 1,096 ms |
| of which the model on the server | 102 ms |
| Whole `find_element` | 1,615 ms |

The plugin shrinks each screenshot to a 540 px wide JPEG before upload (about 80 KB instead of 1 to 2 MB), which cut the round trip from 2.4 s to 1.1 s in the same test. Most of what remains is the driver's screenshot and the network; closer to Singapore, or with `MANINA_API_KEY` going straight to llm.manina.ai, it is shorter.

## How it works

1. `find_element("-manina", text)` takes a screenshot through your driver.
2. The screenshot and text go to Manina's locate API, which returns the element's box in screenshot pixels and whether it is on screen.
3. The plugin converts pixels to the driver's tap coordinates (points on iOS, pixels on Android) and returns an element. `click` is a W3C touch tap at its center.

Every other locator strategy and command goes straight to your driver.

## Links

- Model, Playground and pricing: [manina.ai/llm](https://manina.ai/llm)
- Locate API reference: [manina.ai/docs/api-locate](https://manina.ai/docs/api-locate)
- Report a bad locate: pass the call's id to [`POST /v1/report`](https://manina.ai/docs/api-report)

MIT License.
