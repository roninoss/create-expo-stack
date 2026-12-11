---
'create-expo-stack': patch
---

Remove the anonymous usage analytics that wrote each run's configuration to a Google Sheet using an embedded Google Cloud service account credential. The CLI no longer embeds any credential or sends usage data.
