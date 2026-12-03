# ---------------------------------------------------------------------------
# Samples bucket (demo chapter text) and developer access.
#
# Developers run the app on their own Macs (pnpm start:local) with their own
# ADC, so they need Vertex access on the project and read access to the demo
# chapter. They get nothing on the data bucket: the app writes locally
# (DATA_DIR). Viewers use the deployed app instead (main.tf, IAP).
# ---------------------------------------------------------------------------
resource "google_storage_bucket" "samples" {
  name                        = "${var.project_id}-chapter2reel-samples"
  location                    = upper(var.region)
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false

  # Keep old copies of the chapter if it is overwritten; no TTL on purpose.
  versioning {
    enabled = true
  }

  depends_on = [google_project_service.apis]
}

locals {
  developer_project_roles = [
    "roles/aiplatform.user",
    # ADC with a quota project (gcloud auth application-default set-quota-project)
    # needs serviceusage.services.use on that project.
    "roles/serviceusage.serviceUsageConsumer",
  ]
  developer_project_bindings = {
    for pair in setproduct(var.developers, local.developer_project_roles) :
    "${pair[0]} ${pair[1]}" => { email = pair[0], role = pair[1] }
  }
}

moved {
  from = google_project_iam_member.teammates
  to   = google_project_iam_member.developers
}

resource "google_project_iam_member" "developers" {
  for_each = local.developer_project_bindings

  project = var.project_id
  role    = each.value.role
  member  = "user:${each.value.email}"
}

moved {
  from = google_storage_bucket_iam_member.teammates_samples
  to   = google_storage_bucket_iam_member.developers_samples
}

resource "google_storage_bucket_iam_member" "developers_samples" {
  for_each = toset(var.developers)

  bucket = google_storage_bucket.samples.name
  role   = "roles/storage.objectViewer"
  member = "user:${each.value}"
}

# The deployed app fetches the demo chapter from here (SAMPLES_GCS_URI).
resource "google_storage_bucket_iam_member" "agent_samples" {
  bucket = google_storage_bucket.samples.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.agent.email}"
}
