# Course brief: Project 2 requirements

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
