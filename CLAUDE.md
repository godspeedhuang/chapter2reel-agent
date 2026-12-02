# Novel Adaptation Agent: rules for Claude

Project 2 of 15.071 The AI Edge. Overview and setup: `README.md`.

## Cost rules

- Never upgrade or change GCP billing. The project `the-ai-edge-final-project` is on the Free Trial ($300 credit).
- `MEDIA_BACKEND=mock` (placeholder images and voice) for flow and UI work; text still calls Vertex. Env layout: `.env.example`.
- Estimate the cost before any real run. Ask the owner before anything over $5 or any loop without a cap.
- Do not raise `MAX_RETRIES` (2), `maxSteps` (25) or the default shot count.
- Vertex only through ADC (`gcloud auth application-default login`); the org disallows API keys.
- Nothing left idle in the cloud. Infra lives in Terraform (`infra/`). Keep the budget alert.
- No Veo, Pro or preview image models without the owner's approval.
- Stop on any billing or quota error; do not retry around it.

## Known limits

- Everything (agent, JSON tools, critic, images, TTS) runs on Vertex through ADC. On the Free Trial account every Gemini call returns 403 "requires an eligible paid billing account" (text in `global`, images in `us-central1` too; checked 2026-12-02), so the app needs the upgraded billing account, with the budget kill switch in `infra/` in place first.
- Text models are served from `global` only (`GOOGLE_CLOUD_LOCATION`); images and TTS from `us-central1` (`MEDIA_LOCATION`).

## Git

- Never commit `.env.local`, keys or `data/`. The owner commits.
