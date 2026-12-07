# infra/: GCP setup for the Project 2 agent (Terraform)

Terraform for running the Chapter2Reel agent (the parent folder) on GCP
project `the-ai-edge-final-project`. Text, images and TTS all go through Vertex
AI with a service account, so the app needs **no API keys**.

> **Cost rule:** the whole project must never spend more than **$200**.
> Terraform never changes billing. Upgrading the account is a step you do
> yourself in the console, and only **after** the cap below is applied and
> tested.

## Architecture

Status on 2026-12-03: applied. Cloud Run runs image `agent:83a043b` behind IAP
with the custom OAuth client `chapter2reel-iap` (step 5), and Gmail sign-in
works. The consent screen is in Testing, so viewers must also be test users.
The kill switch is live (`kill_switch_dry_run = false`). Vertex quota caps:
Veo at its 5/min default, reopened 2026-12-07 for video tests (step 6; images are fixed by Google at 2/min, text has no
per-project quota).
Dashed boxes are things Terraform does not create (the Mac, the repo, the
Vertex models, the billing link); dotted arrows are optional or only active
once configured (`secret_env`, `vertex_quota_caps`). Cloud Run is created only
when `deploy_service = true`; the kill switch only logs while
`kill_switch_dry_run = true`. Source: [`architecture.mmd`](architecture.mmd),
rendered: [`architecture.svg`](architecture.svg). Keep both in sync with the
`.tf` files (see [`AGENTS.md`](AGENTS.md)).

```mermaid
%% Source of truth for the infra diagram. Keep in sync with *.tf (see AGENTS.md).
flowchart LR
  subgraph LOCAL["Local dev (Mac)"]
    DEV["Next.js app<br/>gcloud ADC"]
    REPO["Git repo<br/>gitleaks hook + CI"]
  end

  TEAM["Developers: pnpm start:local<br/>own ADC, developers var"]
  VIEW["Viewers (Google Group)<br/>browser only, viewer_group"]

  subgraph GCP["GCP project: the-ai-edge-final-project"]
    subgraph SERVING["Serving (us-central1)"]
      AR[("Artifact Registry<br/>chapter2reel<br/>keeps 3 newest")]
      IAP["IAP Google sign-in<br/>OAuth client set in console"]
      RUN["Cloud Run chapter2reel<br/>IAP only, 0 to 1 instance<br/>deploy_service flag"]
      SA["SA chapter2reel-run"]
    end
    subgraph STORAGE["Storage"]
      DATA[("GCS data bucket<br/>/mnt/data, 60-day TTL")]
      SM[("Secret Manager<br/>empty by default")]
      SAMPLES[("GCS samples bucket<br/>demo chapter, versioned")]
    end
    subgraph AI["Vertex AI (external models)"]
      TEXT["Gemini text<br/>global"]
      MEDIA["Image + TTS<br/>global"]
      QUOTA["Quota overrides<br/>Veo 5/min (default)"]
    end
    subgraph GUARDS["Cost guards"]
      TOPIC["Pub/Sub topic<br/>budget-kill-switch"]
      FN["Function budget-kill-switch<br/>detach at $150<br/>DRY_RUN flag"]
      SRC[("GCS function source")]
      CHAN["Monitoring email channels<br/>alert_emails (tfvars)"]
    end
  end

  subgraph BILLING["Billing account"]
    BUDGET["Budget $200<br/>emails at 5/10/25/50/75/100/125/150/200"]
    BA["Billing link"]
  end

  REPO -- "source, scanned per commit" --> DEV
  DEV -- "ADC calls" --> TEXT
  DEV -- "ADC calls" --> MEDIA
  DEV -- "build-image.sh<br/>(Cloud Build, committed HEAD)" --> AR
  DEV -- "browser<br/>(iap.httpsResourceAccessor)" --> IAP
  VIEW -- "browser<br/>(iap.httpsResourceAccessor)" --> IAP
  IAP -- "run.invoker<br/>(IAP service agent)" --> RUN
  AR -- "image" --> RUN
  RUN -- "runs as" --> SA
  SA -- "aiplatform.user" --> TEXT
  SA -- "aiplatform.user" --> MEDIA
  SA -- "demo chapter<br/>(storage.objectViewer)" --> SAMPLES
  RUN -- "images, audio, state<br/>(storage.objectUser)" --> DATA
  DEV -- "upload chapter" --> SAMPLES
  TEAM -- "ADC calls<br/>(aiplatform.user)" --> TEXT
  TEAM -- "ADC calls<br/>(aiplatform.user)" --> MEDIA
  TEAM -- "read chapter<br/>(storage.objectViewer)" --> SAMPLES
  SM -. "secret env (opt.)" .-> RUN
  BUDGET -- "cost updates" --> TOPIC
  TOPIC -- "trigger" --> FN
  SRC -- "code zip" --> FN
  FN -- "detach billing<br/>(billing.projectManager)" --> BA
  BUDGET -- "threshold emails" --> CHAN

  classDef ext stroke-dasharray: 5 5
  class TEXT,MEDIA,DEV,REPO,BA,TEAM,VIEW ext
```

## How the $200 cap works

There is no "hard limit" switch in GCP: budgets only send alerts, and billing
data arrives hours late. So there are three layers:

1. **Instant brake: Vertex quotas** (`quotas.tf`). They act immediately (over
   the limit, calls get a 429 error), but only where a model has a
   per-project quota: here Veo is held at its 5/min default and TTS at 10/min. Images
   are held at 2/min per model by a quota Google fixes; the text model has
   none (step 6).
2. **Kill switch: budget + function** (`budget.tf`). A $200 budget publishes
   every cost update to Pub/Sub. A small Cloud Function reads them, and once
   cost reaches **$150** it **detaches the billing account from the project**,
   which stops every paid service in it. The $50 gap covers the hours of billing
   lag. Its service account can only unlink billing from this one project.
3. **Email alerts** to the billing account's admins, plus any `alert_emails`
   in `terraform.tfvars` (Cloud Monitoring email channels), when actual spend reaches
   $5, $10, $25, $50, $75, $100, $125, $150 and $200 (`budget_alert_amounts_usd`).
   Each threshold emails once per budget window, hours after the spend
   (billing lag). There are no forecast alerts: Google allows them only on
   monthly/quarterly/yearly budgets, and this one is a custom window.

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
- **Cloud Run is behind IAP.** Only accounts in `invoker_members`, `viewers`
  and the `viewer_group` Google Group get past Google sign-in; there is no
  public option.
- **Secrets never touch Terraform.** If you ever need one, add its name to
  `secret_env`; Terraform makes an empty Secret Manager slot and you add the
  value with `gcloud secrets versions add` (step 4).
- **`.env*`, `terraform.tfvars` and state are gitignored** and kept out of the
  Docker image.
- **Secret scan.** The repo root has the gitleaks config (`.gitleaks.toml`).
  The pre-commit hook and the GitHub Actions workflow are not in the repo yet,
  so scan by hand before a push: `gitleaks git .` (install with
  `brew install gitleaks`). If a key ever is committed: revoke it first, then
  clean history.

## What it creates

| Resource | Notes |
| --- | --- |
| APIs: Vertex AI, Cloud Run, Artifact Registry, Cloud Build, Storage, IAM, Secret Manager, Billing Budgets, Cloud Billing, Cloud Functions, Eventarc, Pub/Sub, Cloud Quotas, IAP | enabling is free; left on at destroy |
| Service account `chapter2reel-run` | `aiplatform.user` on the project, `storage.objectUser` on the data bucket, `storage.objectViewer` on the samples bucket |
| GCS bucket `<project>-chapter2reel-data` | mounted into Cloud Run at `/mnt/data` (`DATA_DIR`). Private; files auto-delete after 60 days |
| GCS bucket `<project>-chapter2reel-samples` | the demo chapter text. Private, versioned, no TTL, never force-deleted |
| Developer access (`developers`) | per email: `aiplatform.user` and `serviceusage.serviceUsageConsumer` on the project, `storage.objectViewer` on the samples bucket only. Nothing on the data bucket |
| Viewer access (`viewer_group`, `viewers`) | the Google Group and each email: `iap.httpsResourceAccessor` on the Cloud Run service only |
| Artifact Registry `chapter2reel` | keeps the 3 newest images |
| Cloud Run `chapter2reel` | min **0**, max **1** instance, CPU only during requests, 1 vCPU / 2 GiB, 15-min timeout. IAP on: only the IAP service agent has `run.invoker`; `invoker_members` and `viewers` get `iap.httpsResourceAccessor` |
| Budget, Pub/Sub topic, function `budget-kill-switch` | the cap above. Function SA: `billing.projectManager` on this project only, plus `serviceusage.serviceUsageConsumer` (Eventarc requires it for the trigger) |
| Quota preferences | only the ones you list in `vertex_quota_caps` |

Idle cost is close to $0 (everything scales to zero; storage is cents).

## Prerequisites (on the Mac)

```bash
brew install terraform          # >= 1.6
gcloud auth login
gcloud auth application-default login   # Terraform uses these credentials
gcloud config set project the-ai-edge-final-project
```


## Steps

All commands run from this folder (`chapter2reel-agent/infra`).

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

Status: the dry-run test passed on 2026-12-03 (the log showed `DRY_RUN: would
detach billing account ...` and billing stayed enabled), and the switch was
then set live. The function's role cannot read billing info, so the log also
shows "Could not read billing info ... assuming billing is enabled"; that is
expected. The detach call itself cannot be tested without really cutting
billing.

To re-test later without cutting billing: set `kill_switch_dry_run = true`,
apply, publish the fake notification above, check the log, then set it back to
`false` and apply. With the switch live, only publish amounts below
`kill_switch_usd`.

### 3. Build and push the image

```bash
scripts/build-image.sh     # prints image_tag = "<short sha>"
```

It builds the **committed HEAD** only (`git archive`, so uncommitted changes
stay out) with Cloud Build as the `function-builder` service account, and pushes
`.../chapter2reel/agent:<short sha>`. No Docker needed on the Mac.

### 4. (Only if you ever add a secret)

Add the env name to `secret_env` (value `false`), apply, then:

```bash
printf '%s' 'PASTE_VALUE' | gcloud secrets versions add <kebab-case-name> --data-file=-
```

Set its `secret_env` value to `true` and apply. The value never appears in
Terraform files or state.

### 5. Deploy Cloud Run behind IAP

Once per project, before the first deploy (IAP needs its service agent to
exist so Terraform can grant it `run.invoker`):

```bash
gcloud services enable iap.googleapis.com --project the-ai-edge-final-project
gcloud beta services identity create --service=iap.googleapis.com --project the-ai-edge-final-project
```

In `terraform.tfvars` set `deploy_service = true` and `image_tag` to the tag
step 3 printed, then:

```bash
terraform plan -out tfplan && terraform apply tfplan
terraform output service_url
```

**Once: OAuth client for outside accounts** (done 2026-12-03). IAP's default
Google-managed OAuth client only admits accounts inside the organization, so
Gmail viewers need a custom client with an External audience. Terraform cannot
create it (the IAP OAuth Admin API was shut down on 2026-03-19), and the
Cloud Run console showed no "Auto generate credentials" option, so it was made
by hand. Docs:
<https://docs.cloud.google.com/run/docs/securing/identity-aware-proxy-cloud-run>,
<https://docs.cloud.google.com/iap/docs/custom-oauth-configuration>.

1. **Branding** (Google Auth Platform > Branding): app name `Chapter2Reel`,
   support and contact email = the owner, audience **External**.
2. **Audience**: the app stays in **Testing**. Add every viewer under
   **Test users** (up to 100). "Publish app" needs a homepage and a privacy
   policy URL; once published, the test-user list is no longer needed and the
   Google Group alone decides.
3. **Client** (Google Auth Platform > Clients > Create client): type
   **Web application**, name `chapter2reel-iap`. Then open it and add the
   authorized redirect URI
   `https://iap.googleapis.com/v1/oauth/clientIds/<CLIENT_ID>:handleRedirect`.
   Keep the client secret private (never in git or chat).
4. **Attach it to IAP** on the service. In a terminal (zsh); the secret is
   typed at a hidden prompt and the temp file is deleted right away:

   ```bash
   CID=<CLIENT_ID>
   read -rs "SEC?Client secret: "; echo
   F=$(mktemp)
   printf 'accessSettings:\n  oauthSettings:\n    clientId: %s\n    clientSecret: %s\n' "$CID" "$SEC" > "$F"
   gcloud iap settings set "$F" --project=the-ai-edge-final-project --resource-type=cloud-run --region=us-central1 --service=chapter2reel
   rm -f "$F"; unset SEC
   ```

5. **Check**: `gcloud iap settings get --project=the-ai-edge-final-project --resource-type=cloud-run --region=us-central1 --service=chapter2reel`
   shows `oauthSettings.clientId`, and opening `service_url` signed out
   redirects to Google sign-in with that `client_id`.

Who gets in, in Testing mode: a viewer must be **both** a test user (step 2)
and a member of the `viewer_group` Google Group (IAP permission). Either one
alone gets "access blocked" or 403.

New version: see "Deploy a new version" below.

### Developer access (run it locally)

Add the email to `developers` in `terraform.tfvars` and apply. The developer
then runs `pnpm start:local` in the repo (it signs them in with
`gcloud auth application-default login`, sets the quota project and starts
http://localhost:3000). Their Vertex calls bill to this project and count
against the same cap; their output stays in their own `data/`.

### Viewer access (browser only)

The viewer opens the `service_url`, signs in with Google, and uses the app.
Nothing to install. Everyone shares one project state on the deployed app (one
instance, one data bucket), so two viewers at once can overwrite each other's
run.

**Add or remove a viewer.** While the consent screen is in Testing there are
two lists, and a viewer must be on both:

1. The Google Group in `viewer_group` (groups.google.com > the group >
   Members). An invite must be accepted before it counts. IAP picks up changes
   within minutes; no Terraform run.
2. Google Auth Platform > Audience > **Test users** (up to 100).

To remove someone, take them off both. The group stays even if the app is ever
published: publishing only drops the test-user list, and the group (IAP
permission) is what keeps everyone else out. Keep the group private (members
only, invited users only). Single accounts can also go in `viewers` (then
apply), but the group is easier.

### Deploy a new version

1. Commit the app changes (the build only takes committed HEAD).
2. `scripts/build-image.sh`, note the printed `image_tag`.
3. Set `image_tag` in `terraform.tfvars`.
4. `terraform plan -out tfplan`: expect 1 to change (the Cloud Run service),
   nothing else.
5. `terraform apply tfplan`. IAP, the OAuth client and access lists stay as
   they are.

### Troubleshooting

- `next build` fails in Cloud Build with "Google Vertex project setting is
  missing": the build stage needs `GOOGLE_CLOUD_PROJECT` because `lib/agent`
  creates the Vertex client at load time. Fixed in the Dockerfile (commit
  83a043b); no credentials are used during the build.
- Gmail account gets "access blocked" at sign-in: it is not a test user, or IAP
  still uses the Google-managed client (`gcloud iap settings get ...` shows no
  `oauthSettings.clientId`). See step 5.
- Signed in but 403 from IAP: the account is not in the viewer group (or the
  invite is not accepted yet), and not the owner.
- Kill-switch function create fails with a 403 from Eventarc: its service
  account needs `serviceusage.serviceUsageConsumer` (already in `budget.tf`).
  Its log line "Could not read billing info ... assuming billing is enabled" is
  expected; the role cannot read billing info.

### 6. Vertex quota caps

Quotas are the only instant brake (over the limit, calls get 429 at once;
billing data lags by hours). What the project allows, checked 2026-12-03
(images corrected 2026-12-07):

| Model (all `global`) | Per-project quota | Set here |
| --- | --- | --- |
| `gemini-3.5-flash-lite` (text, agent) | none (Dynamic Shared Quota) | nothing possible |
| `gemini-3.1-flash-lite-image` (images) | 2 requests/min per base model (`GenContentImageGenRequestsPerMinutePerProjectPerBaseModelGlobal`), **fixed by Google** | nothing possible: a raise returns 400 `is_fixed` |
| `gemini-2.5-flash-image` in `us-central1` | 2 requests/min (`GenerateContentImageGenRequestsPerMinutePerProjectPerBaseModel`), also a fixed system limit (console shows Adjustable: No) | nothing possible |
| `gemini-2.5-flash-preview-tts` (voice) | 10 requests/min by default | left at 10 |
| Veo 3.1, fast, lite (`us-central1`) | 5 requests/min by default (checked 2026-12-07) | **5** (`increase = true`): was 0, reopened for video tests |

So for text the limits are the app's cost gate, `max_instances = 1` and the
kill switch. The Veo entries are in `vertex_quota_caps` in `terraform.tfvars`
(the variable is named "caps", but an entry with `increase = true` asks for
more; that also needs `quota_contact_email`). Apply
with `terraform plan -out tfplan && terraform apply tfplan`, then check under
*IAM & Admin > Quotas*. Lowering a quota may take a few minutes to show. An
increase is a request: Google may grant less or take hours. Check it with

```bash
gcloud beta quotas preferences describe <entry name> \
  --project=the-ai-edge-final-project --format='yaml(quotaConfig)'
```

(`grantedValue` is what Google allowed; `stateDetail` explains a partial grant).

To look again (ids change between model generations):

```bash
gcloud beta quotas info list --service=aiplatform.googleapis.com \
  --project=the-ai-edge-final-project --format=json > /tmp/vertex-quotas.json
grep -n -i -E 'gemini-3.5-flash-lite|gemini-3.1-flash-lite-image|tts|veo' /tmp/vertex-quotas.json | head -50
```

### 7. Demo chapter upload

Upload it once (path in `../samples/README.md`); developers' local apps and the
deployed app both fetch it from here through `SAMPLES_GCS_URI`:

```bash
gcloud storage cp ../samples/<chapter>.json "$(terraform output -raw samples_bucket)/"
```

### App settings

Model names, backends and `SAMPLES_GCS_URI` are in `app_env` (see
`variables.tf`; keep them in step with `../.env.example`). Terraform also sets
`DATA_DIR=/mnt/data`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION=global`
and `FFMPEG_PATH`. `MEDIA_LOCATION` is `global` too.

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
  `apply`; others get access through `developers` and `viewers`.
