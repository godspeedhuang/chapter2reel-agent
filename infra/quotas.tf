# ---------------------------------------------------------------------------
# Instant brake: lower Vertex AI request quotas for the text, image and TTS
# models.
# Quotas apply immediately (no billing lag): once a limit is reached, further
# calls get 429 until the window resets.
#
# Checked 2026-12-03 (gcloud beta quotas info list): the app's text and image
# models (gemini-3.5-flash-lite, gemini-3.1-flash-lite-image, global) are on
# Dynamic Shared Quota, so there is no per-project quota to lower. TTS
# (gemini-2.5-flash-preview-tts, global) defaults to 10 requests/min. What is
# set here: Veo video blocked at 0/min, since the app never uses it.
# ---------------------------------------------------------------------------
resource "google_cloud_quotas_quota_preference" "vertex_caps" {
  for_each = { for c in var.vertex_quota_caps : c.name => c }

  parent        = "projects/${var.project_id}"
  name          = each.value.name
  service       = "aiplatform.googleapis.com"
  quota_id      = each.value.quota_id
  dimensions    = each.value.dimensions
  justification = "Course project: cap spend on the free/limited budget."

  quota_config {
    preferred_value = tostring(each.value.value)
  }

  # Lowering a quota below current usage needs this acknowledgement.
  ignore_safety_checks = "QUOTA_DECREASE_PERCENTAGE_TOO_HIGH"

  depends_on = [google_project_service.apis]
}
