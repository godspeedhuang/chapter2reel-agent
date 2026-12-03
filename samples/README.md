# Demo chapter (not in git)

`load_chapter` with no text reads `samples/forge-of-destiny-prologue.json`. The chapter text belongs to its author, so the file is gitignored; recreate it locally before running the demo or building the Docker image:

```json
{
  "title": "Forge of Destiny",
  "author": "Yrsillar",
  "chapterTitle": "Prologue-Smelting",
  "sourceUrl": "https://www.royalroad.com/fiction/21188/forge-of-destiny/chapter/301255/prologue-smelting",
  "text": "<full chapter text>"
}
```

Teammates do not need to rebuild it: with `SAMPLES_GCS_URI` set in `.env.local` (the private `gs://` path of this file in the team GCP project), `load_chapter` downloads it once through ADC and caches it here. You need read access to that bucket.

The text comes from the Project 1 dataset (HF `OmniAICreator/RoyalRoad-1.61M`, the first chapter of that book). Any other chapter works too: paste it in the chat, or pass `text` to `load_chapter`.
