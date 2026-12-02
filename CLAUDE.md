# Chapter2Reel Agent: rules for Claude

Project 2 of 15.071 The AI Edge (MIT, Fall 2026), team of three: Yinqi (Erich) Yu, Hongyu Yue, Syuan-Bo Huang. **Due 2026-12-08**, Demo Day 2026-12-09. Overview and setup: `README.md`. Status and day plan: `PLAN.md`.

## Course requirements for Project 2

Source: the course syllabus and the *Team project description* handout (Fall 2026, in the owner's notes). Summary, not the original text. Instructor Alex Jacquillat; TAs Georgia Abou Chebel, Josh Drossman, Ayushman Gupta. Team projects are 50% of the grade (weekly assignments 40%, attendance 10%); solutions go into a public online portfolio.

- **Relevant lectures:** 11/16 large language models; 11/18 and 11/23 LLM applications; 11/25 and 11/30 LLM agents; 12/02 text-to-image diffusion ("Creating marketing content"); 12/07 responsible and ethical AI; 12/09 Demo Day. HW 9 (LLM agents) due 12/04.
- **GenAI policy:** AI use is encouraged, but the authors stay responsible for the correctness, interpretation and quality of every deliverable; submitting material that was not understood, verified or attributed is not allowed.

- **Assignment:** design and prototype an AI-powered application built on LLMs, retrieval-augmented generation or AI agents ("Generative and agentic AI") that addresses a meaningful business or policy problem.
- **Core work:** turn the problem into a well-defined set of tasks; identify the knowledge, data, tools and external systems the application needs; design the architecture and workflow; make deliberate choices about models, prompts, knowledge sources, tools and agent behavior. The prototype must be functional and end to end.
- **Evaluation:** rigorous, through sample inputs and outputs that show both successes and failure modes. Also evaluate how augmenting the workflow creates practical value, and the path to implementation, adoption and change management.
- **What the grading values:** a clear understanding of the problem, the role and design of the agentic solution, the value created relative to the existing process, what deployment and adoption require, and the limitations and risks. An honest analysis of an imperfect system, with thoughtful diagnosis and clear recommendations, beats an impressive demo with erratic behavior. Complexity is not a goal in itself.
- **Four questions every project answers:** What problem are we solving (stakeholder, current process, opportunity)? What can AI do? Does it work (against appropriate benchmarks)? Does it matter (revenue, cost, risk, quality)?
- **Deliverables:**

| Deliverable | Audience | Content |
|---|---|---|
| 2-minute video | Target stakeholder | Self-contained demo or pitch |
| Deck, 5–10 slides | Target stakeholder | Problem, AI solution (for Project 2: **the agentic workflow**), business impact, recommendations |
| GitHub repo + one-page README | A data scientist or ML engineer at the target organization | Application code (or exported workflow), system architecture, setup instructions, usage |

- **How our deliverables map:** the README is the one-page technical README (architecture, setup, usage). The deck must explain the agentic workflow: the `get_workflow_plan` state machine, the three human-in-the-loop gates (characters, storyboard, cost), the critic retry loop and the fixed tools. Evaluation should show sample chapters with good outputs and failure modes.
- Public portfolio work must not contain confidential, proprietary, personally identifiable or otherwise restricted data (hence the gitignored demo chapter, see `samples/README.md`).

## Continuity with Project 1

Project 1 (due 2026-11-20, repo `godspeedhuang/royalroad-breakout`, local folder `../../Project 1`) is the predictive half of the same story; Project 2 is the generative half, for the same stakeholder.

- **Stakeholder:** Royal Road's recommendation team: many new serials, few recommendation slots, and first-time authors get buried.
- **Project 1 result:** using only what exists when chapter 3 is published (text of the first three chapters as `text-embedding-3-small` vectors, tags, first-book flag), a logistic regression picks future top-10%-by-followers serials within their release quarter. 2023 test year: AUC 0.887; at 50 slots per quarter it picks 34 hits vs 14 for the best business rule (68% vs 28%); first-time authors get 61% vs 27%. In Recall@slots terms (slots = number of hits): 0.482 vs 0.261. Base case about $39k a year in extra ad revenue. Taste drifts with the market (retrain yearly).
- **Project 2 picks up from there:** once a promising chapter is found, the agent turns it into a 60–90 s vertical motion comic (a "reel") that Royal Road or the author can use to promote the serial, with a human approving characters, storyboard and cost. The Project 1 model is not wired into the MVP; a "pick the book" tool that uses its score is optional, after the core flow works.
- **Shared data:** the demo chapter (*Forge of Destiny*, "Prologue-Smelting") comes from the Project 1 dataset, HF `OmniAICreator/RoyalRoad-1.61M`. Chapter text belongs to its authors and stays out of git.
- **Links:** Project 1 repo https://github.com/godspeedhuang/royalroad-breakout , Atlas https://godspeedhuang.github.io/royalroad-breakout/ , HF dataset https://huggingface.co/datasets/syuanbo/royalroad-breakout . GitHub account `godspeedhuang`, HF account `syuanbo` (they differ).
- Project 1's demo page (`docs/demo/`) already has a "Project Two: Agentic solution" placeholder; link it to this repo only after Project 1 grading is over. Until then, do not change the Project 1 repo from here.

## Conventions (same as Project 1)

- Talk to Syuan-Bo in Traditional Chinese, keeping technical terms in English. Everything in the repo (code, comments, docs, commit messages) is in English.
- Documents do not use em dashes; use parentheses, commas, colons or separate sentences. Decks and outward-facing text do not use "·" as a separator.
- Commits are split by function with "Area: one-line description" messages. Public uploads (creating a public repo, pushing) are done by the owner.
- Several Claude sessions may edit this folder at once: reread a file before editing it.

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
