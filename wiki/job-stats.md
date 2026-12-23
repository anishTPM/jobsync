---
type: how-to
title: Job Stats
description: How many jobs were scanned, scored below the match threshold, saved and applied to over the last 7 or 30 days, and what each number counts.
feature: jobs
tags: [job stats, statistics, jobs scanned, below threshold, jobs saved, applied, funnel, sources, automations]
aliases: [statistics, job search progress, how many jobs did I apply to, how many jobs were scanned]
status: stable
stale_after: 2027-12-31
---

# Job Stats

## How do I see how my job search is going?

Open the avatar menu at the bottom of the sidebar and choose **Job Stats** (this fork only). It covers the last 7 or 30 days. **Jobs scanned** counts every job your automations fetched, so a job still open on a board is counted again on each run; the "new" figure under it leaves out repeats and jobs you already have. **Below threshold** is how many jobs the AI scored under the automation's match threshold; these are not saved, so they can't be listed. For the same reason, a job that stays open and below the threshold counts as new, and may be scored again, on every run. **Jobs saved** covers automations, jobs you added and jobs added by chat or an API token. **Applied** goes by the applied date.

Below the cards are the daily chart, the scan-to-applied funnel, interviews, offers and rejections, your review queue, sources, top companies and a table per automation.

## Why are my scan numbers lower than I expected?

Deleting an automation or its run history also removes its scan numbers, and failed runs count as 0 scanned.
