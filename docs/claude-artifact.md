# Realistic Tracker in Claude

Realistic Tracker can also run inside **Claude**, as an artifact: a page in your own Claude account. It's the same app as the download: hours, habits, mood, money, who owes you, tasks, a journal, reports and the dashboard.

## Is it private?

Yes. Your copy of the tracker lives in **your** Claude account, and your data is saved in a part of the page's storage that **only you** can read. The person who gave you the tracker can't see it, and neither can anyone you share the page with.

Because it's saved in your Claude account, it's there on every device where you open the page in Claude while signed in: your laptop, your phone, the Claude app.

## What you need

- A Claude account, signed in at claude.ai or in the Claude app.
- That's it. Opening the page is all it takes to use it.

## Make your own copy (one minute, once)

1. Open a new chat with Claude.
2. Copy everything in the box below and paste it in. You can also copy it from [`artifact/PROMPT.md`](../artifact/PROMPT.md).
3. Claude publishes the page and gives you a link. Open it, and bookmark it or pin it.

````text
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
````

The page loads the app's files from jsDelivr, a free public code host. Your data never goes there: it stays in Claude.

Make a copy for yourself only. If you share your page with someone, they see a message asking them to make their own copy, because each person's data can only be saved in their own account.

## Back up and move

**Settings → Data → Back up now** saves an Excel file (`.xlsx`) with all your data. Claude asks you to confirm the save.

- The backup works in all three versions of Realistic Tracker: this one, the web app and the Excel template. To move, back up in one and use **Settings → Data → Restore** in the other.
- A backup is your own copy outside Claude. The tracker reminds you now and then.

## Good to know

- The tracker shows **Saved to your Claude account** at the bottom of the menu. If something couldn't be saved, a banner says so and offers a backup, and the tracker keeps trying.
- If you have the page open on two devices, changes from the other one show up within a minute, or as soon as you switch back to the page.
- Storage: the page can hold about 25,000 saved parts and 100 MB. The tracker packs a month of entries into one part (a day, for hours), so that's decades of daily use.
- If the page says **Can't reach your saved data yet**, Claude didn't answer in time. Nothing was changed. Check your connection and press Retry.
