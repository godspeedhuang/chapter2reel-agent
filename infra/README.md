# infra/ — GCP setup for the Project 2 agent (Terraform)

Terraform for running the Chapter2Reel agent (the parent folder) on GCP
project `the-ai-edge-final-project`. Text, images and TTS all go through Vertex
AI with a service account, so the app needs **no API keys**.

> **Cost rule:** the whole project must never spend more than **$200**.
> Terraform never changes billing. Upgrading the account is a step you do
> yourself in the console, and only **after** the cap below is applied and
> tested.

## How the $200 cap works

There is no "hard limit" switch in GCP: budgets only send alerts, and billing
data arrives hours late. So there are three layers:

1. **Instant brake: Vertex quotas** (`quotas.tf`). Lower per-minute/per-day
   request limits for the text, image and TTS models. These act immediately;
   over the limit, calls get a 429 error.
2. **Kill switch: budget + function** (`budget.tf`). A $200 budget publishes
   every cost update to Pub/Sub. A small Cloud Function reads them, and once
   cost reaches **$150** it **detaches the billing account from the project**,
   which stops every paid service in it. The $50 gap covers the hours of billing
   lag. Its service account can only unlink billing from this one project.
3. **Email alerts** at $50 / $100 / $150 / $200.

The budget counts **gross usage** (credits excluded), so leftover trial credit
can't hide spend: the switch trips at $150 of usage whether credit or your card
pays. If you would rather spend the credit first and cap only what you pay, set
`budget_counts_credits = true`. The budget window runs Dec 1 to Feb 28 and is
cumulative, not monthly.

After a kill: the app stops working. Billing comes back when you re-link the
account (*Billing → Account management → Link a billing account*). Don't leave
it unlinked for weeks, or Google may delete the project's resources.

## Keeping keys from leaking

- **No keys at all on GCP.** The org policy blocks API keys, and Cloud Run and
  the function use service accounts with only the roles they need.
- **Cloud Run is private.** Only accounts in `invoker_members` can call it;
  there is no public option. You open it through `gcloud run services proxy`.
- **Secrets never touch Terraform.** If you ever need one, add its name to
  `secret_env`; Terraform makes an empty Secret Manager slot and you add the
  value with `gcloud secrets versions add` (step 4).
- **`.env*`, `terraform.tfvars` and state are gitignored** and kept out of the
  Docker image.
- **Secret scan on every commit and push.** gitleaks runs as a pre-commit hook
  and in GitHub Actions (repo root: `.pre-commit-config.yaml`,
  `.github/workflows/secret-scan.yml`). One-time setup:
  `brew install pre-commit && pre-commit install` from the repo root.
  If a key ever is committed: revoke it first, then clean history.

## What it creates

| Resource | Notes |
| --- | --- |
| APIs: Vertex AI, Cloud Run, Artifact Registry, Cloud Build, Storage, IAM, Secret Manager, Billing Budgets, Cloud Billing, Cloud Functions, Eventarc, Pub/Sub, Cloud Quotas | enabling is free; left on at destroy |
| Service account `chapter2reel-run` | `aiplatform.user` on the project, `storage.objectUser` on the data bucket only |
| GCS bucket `<project>-chapter2reel-data` | mounted into Cloud Run at `/mnt/data` (`DATA_DIR`). Private; files auto-delete after 60 days |
| Artifact Registry `chapter2reel` | keeps the 3 newest images |
| Cloud Run `chapter2reel` | min **0**, max **1** instance, CPU only during requests, 1 vCPU / 2 GiB, 15-min timeout, private |
| Budget, Pub/Sub topic, function `budget-kill-switch` | the cap above. Function SA: `billing.projectManager` on this project only |
| Quota preferences | only the ones you list in `vertex_quota_caps` |

Idle cost is close to $0 (everything scales to zero; storage is cents).

## Prerequisites (on the Mac)

```bash
brew install terraform          # >= 1.6
gcloud auth login
gcloud auth application-default login   # Terraform uses these credentials
gcloud config set project the-ai-edge-final-project
```

Docker Desktop is needed for option A in step 3.

## Steps

All commands run from this folder (`Project 1/agent/infra`).

### 1. Fill in variables

```bash
cp terraform.tfvars.example terraform.tfvars
gcloud billing projects describe the-ai-edge-final-project   # billingAccountName = billingAccounts/<ID>
```

Edit `terraform.tfvars`: `billing_account_id`, and your Google account in
`invoker_members`. Keep `deploy_service = false` and `kill_switch_dry_run = true`
for now.

### 2. Create the cap and base resources (no Cloud Run yet)

```bash
terraform init
terraform plan -out tfplan      # read it before applying
terraform apply tfplan
```

**Test the kill switch** (dry run, so nothing is detached). Send a fake
notification above the limit and read the function's log:

```bash
gcloud pubsub topics publish budget-kill-switch \
  --message '{"budgetDisplayName":"test","costAmount":151,"currencyCode":"USD"}'
sleep 60
gcloud functions logs read budget-kill-switch --region us-central1 --limit 10
# expect: "DRY_RUN: would detach billing account ..."
```

Then set `kill_switch_dry_run = false`, run `terraform apply` again, and
**only now** upgrade the account if you still want to.

### 3. Build and push the image

```bash
IMAGE=$(terraform output -raw image)       # ...-docker.pkg.dev/.../chapter2reel/agent:v1
```

**Option A, local Docker** (Apple Silicon must build for amd64):

```bash
gcloud auth configure-docker us-central1-docker.pkg.dev
docker build --platform linux/amd64 -t "$IMAGE" ..
docker push "$IMAGE"
```

**Option B, Cloud Build** (no Docker needed):

```bash
gcloud builds submit .. --region us-central1 --tag "$IMAGE"
```

### 4. (Only if you ever add a secret)

Add the env name to `secret_env` (value `false`), apply, then:

```bash
printf '%s' 'PASTE_VALUE' | gcloud secrets versions add <kebab-case-name> --data-file=-
```

Set its `secret_env` value to `true` and apply. The value never appears in
Terraform files or state.

### 5. Deploy Cloud Run

Set `deploy_service = true` in `terraform.tfvars`, then:

```bash
terraform plan -out tfplan && terraform apply tfplan
gcloud run services proxy chapter2reel --region us-central1 --port 3000
# browse http://localhost:3000
```

New version: build/push with a new tag, then `terraform apply -var image_tag=v2`
(or change `image_tag` in tfvars).

### 6. Set the Vertex quota caps

List the Vertex quotas for each model and region (the ids and names change
between model generations):

```bash
gcloud beta quotas info list --service=aiplatform.googleapis.com \
  --project=the-ai-edge-final-project --format=json > vertex-quotas.json
grep -n -i -E 'generate_content|gemini-3.5-flash|gemini-2.5-flash-image|tts' vertex-quotas.json | head -50
```

For each matching quota, note its `quotaId` and the dimensions it is split by
(`region`, `base_model`, …), then add entries to `terraform.tfvars`:

```hcl
vertex_quota_caps = [
  {
    name       = "image-rpm"
    quota_id   = "<quotaId from the list>"
    dimensions = { region = "us-central1", base_model = "gemini-2.5-flash-image" }
    value      = 5          # requests per minute
  },
  # same for gemini-2.5-flash-preview-tts (us-central1) and gemini-3.5-flash (global)
]
```

`terraform apply`, then check under *IAM & Admin → Quotas*. If a model has no
per-project quota (Gemini models on Dynamic Shared Quota don't), the kill
switch, `max_instances = 1` and the app's own cost gate are the limits for it.

### App settings

Model names and backends are in `app_env` (see `variables.tf`). Terraform also
sets `DATA_DIR=/mnt/data`, `GOOGLE_CLOUD_PROJECT`,
`GOOGLE_CLOUD_LOCATION=global` (text) and `FFMPEG_PATH`. `MEDIA_LOCATION` is
`us-central1` for images and TTS.

## Turning it off

- At zero instances it already costs ~nothing. To be sure, set
  `deploy_service = false` and apply.
- Remove everything: `terraform destroy`. The data bucket refuses to delete
  while it has files unless `force_destroy_bucket = true`.

## Notes and limits

- The GCS mount is not a full POSIX disk; fine for the MVP's JSON + media, but
  two instances writing one file would clash. Another reason for
  `max_instances = 1`.
- State is local (`terraform.tfstate`, gitignored). Only one person should run
  `apply`; teammates get access through `invoker_members`.
