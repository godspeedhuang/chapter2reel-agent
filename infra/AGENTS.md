# AGENTS.md: infra/

Terraform (IaC) for chapter2reel-agent on GCP project `the-ai-edge-final-project`.
Repo-wide rules, especially the cost rules, are in [../AGENTS.md](../AGENTS.md).
How to apply and what each resource does: [README.md](README.md).

## Keep the diagram in sync

`architecture.mmd` is the diagram's source; the same Mermaid is embedded under
"## Architecture" in `README.md`, and `architecture.svg` is rendered from it.

Any change to `*.tf` that adds, removes or renames a resource, or changes how
resources connect (IAM bindings, triggers, mounts, who calls what), must in the
same commit:

1. update `architecture.mmd`;
2. paste the same Mermaid into the README embed;
3. re-render the SVG: `mmdc -i architecture.mmd -o architecture.svg -b white`.

The root `README.md` embeds `architecture.svg` (no Mermaid copy), so step 3
keeps it in sync with no extra edit.

The diagram shows only what the Terraform declares, plus external actors drawn
dashed (the Mac, the repo, Vertex models, the billing link).

## Terraform

- Run `terraform fmt` and `terraform validate` after every edit.
- `plan` is fine. Never `terraform apply` or `destroy` without the owner's yes.
- Never commit `*.tfvars`, state or `.build/` (already gitignored).

## IAP sign-in

The IAP OAuth client (`chapter2reel-iap`) is made by hand and lives outside
Terraform; its secret exists only in IAP settings. Never commit or print it.
Setup and viewer management: README step 5 and "Viewer access".

## Cost guards

The budget, the kill-switch function and the Vertex quota caps are the only
thing between a bug and a large bill. Never remove or weaken them (raise the
budget or kill threshold, set `kill_switch_dry_run = true` for good, delete
quota caps, raise `max_instances`) without asking the owner first.
