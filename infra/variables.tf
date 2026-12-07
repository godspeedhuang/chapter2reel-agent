variable "project_id" {
  description = "GCP project id."
  type        = string
  default     = "the-ai-edge-final-project"
}

variable "region" {
  description = "Region for Cloud Run, the bucket, Artifact Registry and Vertex AI. Image + TTS models work in us-central1 on the free trial."
  type        = string
  default     = "us-central1"
}

variable "billing_account_id" {
  description = "Billing account id (XXXXXX-XXXXXX-XXXXXX), used only to attach the budget. Terraform never changes billing itself. Find it with: gcloud billing projects describe the-ai-edge-final-project"
  type        = string
}

variable "deploy_service" {
  description = "Create the Cloud Run service. Leave false until the container image has been pushed (see README step 3)."
  type        = bool
  default     = false
}

variable "image_tag" {
  description = "Tag of the agent image in Artifact Registry. Use a new tag per build (e.g. a date or git sha) so Terraform rolls out a new revision."
  type        = string
  default     = "v1"
}

variable "max_instances" {
  description = "Hard ceiling on Cloud Run instances. Keep it at 1 for the course demo so traffic can't scale costs."
  type        = number
  default     = 1
}

variable "invoker_members" {
  description = "IAM members (the owner) allowed past IAP to the deployed app, e.g. [\"user:you@example.com\"]. Everyone in var.viewers is added automatically."
  type        = list(string)
  default     = []
}

variable "object_ttl_days" {
  description = "Objects in the media bucket are deleted after this many days, so nothing lingers after the course."
  type        = number
  default     = 60
}

variable "force_destroy_bucket" {
  description = "Let `terraform destroy` delete the bucket even when it still has files."
  type        = bool
  default     = false
}

# --- Spending cap ------------------------------------------------------------

variable "budget_total_usd" {
  description = "Hard limit you never want to exceed. Alerts and the kill switch are set below it."
  type        = number
  default     = 200
}

variable "budget_alert_amounts_usd" {
  description = "Email alerts when actual spend reaches these amounts (one threshold rule each). Forecast alerts are not possible: Google allows FORECASTED_SPEND only on calendar-period budgets, and this one is a custom period."
  type        = list(number)
  default     = [5, 10, 25, 50, 75, 100, 125, 150, 200]
}

variable "alert_emails" {
  description = "Extra addresses that get the budget threshold emails (besides the billing account admins). Set in terraform.tfvars only, never in committed files."
  type        = list(string)
  default     = []
}

variable "kill_switch_usd" {
  description = "When reported cost reaches this, the function detaches billing from the project. Kept below budget_total_usd because billing data lags by hours."
  type        = number
  default     = 150
}

variable "kill_switch_dry_run" {
  description = "true = the function only logs what it would do. Use it to test, then set false."
  type        = bool
  default     = false
}

variable "budget_counts_credits" {
  description = "false (safest): count gross usage, so trial/promo credits don't hide spend and the cap trips at $X of usage. true: count only what you'd actually pay after credits."
  type        = bool
  default     = false
}

variable "budget_start" {
  description = "Start of the cumulative budget window."
  type        = object({ year = number, month = number, day = number })
  default     = { year = 2026, month = 12, day = 1 }
}

variable "budget_end" {
  description = "End of the cumulative budget window."
  type        = object({ year = number, month = number, day = number })
  default     = { year = 2027, month = 2, day = 28 }
}

variable "vertex_quota_caps" {
  description = "Vertex AI quota overrides: lowered caps, or raises with increase = true (README step 6 shows how to find quota_id and dimensions)."
  type = list(object({
    name       = string # any unique id, lowercase letters/digits/dashes
    quota_id   = string
    dimensions = map(string)
    value      = number
    increase   = optional(bool, false) # true = asking Google for more (needs quota_contact_email)
  }))
  default = []
}

variable "quota_contact_email" {
  description = "Email Google contacts about quota increase requests. Set only in terraform.tfvars."
  type        = string
  default     = null
}

# --- App ---------------------------------------------------------------------

variable "secret_env" {
  description = "Env vars that come from Secret Manager (none needed while everything runs on Vertex through the service account). Key = env name; its secret id is the kebab-case form (MY_KEY -> my-key). Value = pass it to Cloud Run; set true only after adding a secret version with gcloud."
  type        = map(bool)
  default     = {}
}

variable "text_location" {
  description = "Vertex location for Gemini text (GOOGLE_CLOUD_LOCATION). Gemini 3.x text is served from the global endpoint."
  type        = string
  default     = "global"
}

variable "app_env" {
  description = "Plain (non-secret) environment variables for the app. Never put keys here."
  type        = map(string)
  default = {
    MEDIA_BACKEND   = "vertex"
    MEDIA_LOCATION  = "global"
    TEXT_MODEL      = "gemini-3.5-flash-lite"
    IMAGE_MODEL     = "gemini-3.1-flash-lite-image"
    TTS_MODEL       = "gemini-2.5-flash-preview-tts"
    SAMPLES_GCS_URI = "gs://the-ai-edge-final-project-chapter2reel-samples/forge-of-destiny-prologue.json"
  }
}

variable "developers" {
  description = "Google accounts (plain emails) that run the app locally with their own ADC: Vertex access on the project and read on the samples bucket. Real emails only in terraform.tfvars (gitignored)."
  type        = list(string)
  default     = []
}

variable "viewer_group" {
  description = "Google Group (e.g. name@googlegroups.com) whose members may open the deployed app through IAP. Manage who is in it on groups.google.com, no apply needed. Empty = none."
  type        = string
  default     = ""
}

variable "viewers" {
  description = "Google accounts (plain emails) that only open the deployed app in a browser through IAP. No Vertex or bucket access. Real emails only in terraform.tfvars (gitignored)."
  type        = list(string)
  default     = []
}
