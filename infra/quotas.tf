# ---------------------------------------------------------------------------
# Vertex AI quota overrides: mostly lowered caps (instant brake), plus raises
# the app needs (entries with increase = true).
# Quotas apply immediately (no billing lag): once a limit is reached, further
# calls get 429 until the window resets.
#
# Checked 2026-12-03 (gcloud beta quotas info list): the text model
# (gemini-3.5-flash-lite, global) is on Dynamic Shared Quota, so there is no
# per-project quota to lower. TTS (gemini-2.5-flash-preview-tts, global)
# defaults to 10 requests/min.
# Corrected 2026-12-07 (burst test, scripts/image-burst.ts): image generation
# IS capped per project, by GenContentImageGenRequestsPerMinutePerProjectPerBaseModelGlobal,
# default 2 requests/min per base model; 30 parallel calls got 3 images and 27 x 429.
# That global quota is fixed by Google (isFixed): a raise to 60 returned 400
# "is_fixed" on 2026-12-07, so it cannot be changed here. The regional
# counterpart (GenerateContentImageGenRequestsPerMinutePerProjectPerBaseModel)
# is also a fixed 2/min system limit for every model except gemini-experimental
# (console, 2026-12-07), so moving to us-central1 does not help either.
# What is set here: Veo video back at the 5/min default (it was blocked at 0;
# reopened 2026-12-07 to test video models for the render step). Cloud Quotas
# preferences cannot be deleted, so the entries stay and hold the default.
# ---------------------------------------------------------------------------
resource "google_cloud_quotas_quota_preference" "vertex_caps" {
  for_each = { for c in var.vertex_quota_caps : c.name => c }

  parent        = "projects/${var.project_id}"
  name          = each.value.name
  service       = "aiplatform.googleapis.com"
  quota_id      = each.value.quota_id
  dimensions    = each.value.dimensions
  justification = each.value.increase ? "Course project demo; short bursts of storyboard image generation; spend capped by $150 billing kill switch." : "Course project: cap spend on the free/limited budget."
  # Google needs a contact address for increases; it lives only in terraform.tfvars.
  contact_email = each.value.increase ? var.quota_contact_email : null

  quota_config {
    preferred_value = tostring(each.value.value)
  }

  # Lowering a quota below current usage needs this acknowledgement.
  ignore_safety_checks = each.value.increase ? null : "QUOTA_DECREASE_PERCENTAGE_TOO_HIGH"

  depends_on = [google_project_service.apis]
}
