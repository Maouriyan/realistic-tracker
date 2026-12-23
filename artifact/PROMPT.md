Please make me my own copy of Realistic Tracker as an artifact.

1. Publish the HTML below, exactly as it is, as a new artifact page titled "Realistic Tracker". Don't change or shorten it.
2. Give the page these capabilities: {"db":{},"user":{},"downloads":true,"ui":{"claims":"all"}}
   (db keeps my data in my own private part of the page's storage, user tells it who I am, downloads lets me save backup files, ui gives it the whole frame).
3. Then give me the link.

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Realistic Tracker</title>
<meta name="claude:search" content="A private personal tracker for hours, habits, mood, tasks, a journal and money, with a dashboard of widgets. You log each half-hour of your day, tick habits, note spending and money owed to you, and read weekly reports. A calm app look in light and dark. Also called a life tracker, time tracker, habit tracker or budget planner.">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/realistic-tracker@1.0.0/artifact/app.css" crossorigin>
<style>:root{color-scheme:light dark}#rt-boot{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font:16px/1.5 system-ui,sans-serif;color:#5b6470}</style>
</head>
<body>
<div id="root"><p id="rt-boot" role="status">Loading your tracker…</p></div>
<script>
function rtFail(){var b=document.getElementById("rt-boot");if(b&&!window.__rtStarted)b.textContent="The tracker couldn\u2019t load. Check your connection, then reload the page."}
setTimeout(rtFail,30000);
</script>
<script type="module" src="https://cdn.jsdelivr.net/npm/realistic-tracker@1.0.0/artifact/app.js" crossorigin onerror="rtFail()"></script>
</body>
</html>
```
