locals {
  name      = "chapter2reel"
  repo_id   = "chapter2reel"
  image     = "${var.region}-docker.pkg.dev/${var.project_id}/${local.repo_id}/agent:${var.image_tag}"
  data_path = "/mnt/data"
}

data "google_project" "this" {
  project_id = var.project_id
}

# ---------------------------------------------------------------------------
# APIs (enabling an API is free; disable_on_destroy=false keeps them on)
# ---------------------------------------------------------------------------
resource "google_project_service" "apis" {
  for_each = toset([
    "aiplatform.googleapis.com", # Vertex AI / "Agent Platform API"
    "run.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com", # only used if you build with `gcloud builds submit`
    "storage.googleapis.com",
    "iam.googleapis.com",
    "secretmanager.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudbilling.googleapis.com", # the kill switch detaches billing through it
    "cloudfunctions.googleapis.com",
    "eventarc.googleapis.com",
    "pubsub.googleapis.com",
    "cloudquotas.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "serviceusage.googleapis.com",
    "iap.googleapis.com",        # Google sign-in in front of Cloud Run (viewers)
    "monitoring.googleapis.com", # email channels for budget alerts (alert_emails)
  ])
  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Runtime service account (no keys: Cloud Run uses it through ADC)
# ---------------------------------------------------------------------------
resource "google_service_account" "agent" {
  account_id   = "${local.name}-run"
  display_name = "Chapter2Reel agent (Cloud Run runtime)"
  depends_on   = [google_project_service.apis]
}

# Call Vertex AI models (image, TTS, critic).
resource "google_project_iam_member" "agent_vertex" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.agent.email}"
}

# ---------------------------------------------------------------------------
# GCS bucket: media + project state, mounted into Cloud Run at /mnt/data
# ---------------------------------------------------------------------------
resource "google_storage_bucket" "data" {
  name                        = "${var.project_id}-chapter2reel-data"
  location                    = upper(var.region)
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = var.force_destroy_bucket

  lifecycle_rule {
    condition { age = var.object_ttl_days }
    action { type = "Delete" }
  }

  lifecycle_rule {
    condition { age = 1 }
    action { type = "AbortIncompleteMultipartUpload" }
  }

  depends_on = [google_project_service.apis]
}

# Read/write objects in this bucket only.
resource "google_storage_bucket_iam_member" "agent_data" {
  bucket = google_storage_bucket.data.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.agent.email}"
}

# ---------------------------------------------------------------------------
# Artifact Registry: Docker repo for the agent image, keeps the 3 newest
# ---------------------------------------------------------------------------
resource "google_artifact_registry_repository" "agent" {
  repository_id          = local.repo_id
  location               = var.region
  format                 = "DOCKER"
  description            = "Chapter2Reel agent images"
  cleanup_policy_dry_run = false

  cleanup_policies {
    id     = "keep-newest-3"
    action = "KEEP"
    most_recent_versions {
      keep_count = 3
    }
  }

  cleanup_policies {
    id     = "delete-older"
    action = "DELETE"
    condition {
      tag_state  = "ANY"
      older_than = "86400s"
    }
  }

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# Secret Manager: one secret per key in var.secret_env (empty by default;
# e.g. MY_KEY -> secret "my-key"). Terraform creates empty secrets only; you add the
# value with gcloud so it never lands in .tf files, tfvars or Terraform state.
# ---------------------------------------------------------------------------
resource "google_secret_manager_secret" "app" {
  for_each  = var.secret_env
  secret_id = replace(lower(each.key), "_", "-")
  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_iam_member" "agent_app" {
  for_each  = var.secret_env
  secret_id = google_secret_manager_secret.app[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.agent.email}"
}

# ---------------------------------------------------------------------------
# Cloud Run: behind IAP (Google sign-in; only invoker_members, viewers and
# viewer_group get in), scale to zero, at most
# var.max_instances, CPU only during requests
# ---------------------------------------------------------------------------
resource "google_cloud_run_v2_service" "agent" {
  count = var.deploy_service ? 1 : 0

  name                = local.name
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false
  iap_enabled         = true

  template {
    service_account                  = google_service_account.agent.email
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2" # needed for the GCS volume
    timeout                          = "900s"                       # long image/TTS/ffmpeg steps
    max_instance_request_concurrency = 20

    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instances
    }

    volumes {
      name = "data"
      gcs {
        bucket    = google_storage_bucket.data.name
        read_only = false
      }
    }

    containers {
      image = local.image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "2Gi"
        }
        cpu_idle          = true # request-based billing: no CPU charge while idle
        startup_cpu_boost = false
      }

      volume_mounts {
        name       = "data"
        mount_path = local.data_path
      }

      env {
        name  = "DATA_DIR"
        value = local.data_path
      }
      env {
        name  = "GOOGLE_CLOUD_PROJECT"
        value = var.project_id
      }
      env {
        name  = "GOOGLE_CLOUD_LOCATION"
        value = var.text_location
      }
      env {
        name  = "FFMPEG_PATH"
        value = "/usr/bin/ffmpeg"
      }

      dynamic "env" {
        for_each = var.app_env
        content {
          name  = env.key
          value = env.value
        }
      }

      # Secrets are passed only once you mark them true (after adding a version).
      dynamic "env" {
        for_each = { for k, mounted in var.secret_env : k => k if mounted }
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.app[env.key].secret_id
              version = "latest"
            }
          }
        }
      }
    }
  }

  depends_on = [
    google_project_iam_member.agent_vertex,
    google_storage_bucket_iam_member.agent_data,
    google_storage_bucket_iam_member.agent_samples,
    google_secret_manager_secret_iam_member.agent_app,
  ]
}

# Only IAP may invoke the service; people go through IAP's Google sign-in.
# The IAP service agent must exist before apply (README step 5:
# `gcloud beta services identity create --service=iap.googleapis.com`).
resource "google_cloud_run_v2_service_iam_member" "iap_invoker" {
  count = var.deploy_service ? 1 : 0

  name     = google_cloud_run_v2_service.agent[0].name
  location = var.region
  role     = "roles/run.invoker"
  member   = "serviceAccount:service-${data.google_project.this.number}@gcp-sa-iap.iam.gserviceaccount.com"
}

# Who may get past IAP: the owner (invoker_members), every viewer and the
# viewer Google Group. No allUsers. Viewers get nothing else (no Vertex, no
# buckets).
resource "google_iap_web_cloud_run_service_iam_member" "viewers" {
  for_each = var.deploy_service ? setunion(
    var.invoker_members,
    [for e in var.viewers : "user:${e}"],
    var.viewer_group == "" ? [] : ["group:${var.viewer_group}"],
  ) : toset([])

  project                = var.project_id
  location               = var.region
  cloud_run_service_name = google_cloud_run_v2_service.agent[0].name
  role                   = "roles/iap.httpsResourceAccessor"
  member                 = each.value
}
