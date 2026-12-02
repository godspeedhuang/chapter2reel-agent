# ---------------------------------------------------------------------------
# Instant brake: lower Vertex AI request quotas for the text, image and TTS
# models.
# Quotas apply immediately (no billing lag): once a limit is reached, further
# calls get 429 until the window resets.
#
# The exact quota ids and dimensions differ per model and change over time, and
# models on Dynamic Shared Quota have no per-project quota to lower. So the
# list starts empty: README step 6 shows how to look up the ids for
# gemini-3.5-flash (global), gemini-2.5-flash-image and
# gemini-2.5-flash-preview-tts (us-central1), then you add them to
# vertex_quota_caps in terraform.tfvars.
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
