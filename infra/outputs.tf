output "image" {
  description = "Image URL to build and push (README step 3)."
  value       = local.image
}

output "docker_repo" {
  value = "${var.region}-docker.pkg.dev/${var.project_id}/${local.repo_id}"
}

output "bucket" {
  value = google_storage_bucket.data.name
}

output "service_account" {
  value = google_service_account.agent.email
}

output "service_url" {
  value = var.deploy_service ? google_cloud_run_v2_service.agent[0].uri : "(not deployed yet: set deploy_service = true)"
}

output "samples_bucket" {
  description = "Upload the demo chapter here (README: Developer access)."
  value       = "gs://${google_storage_bucket.samples.name}"
}
