# ---------------------------------------------------------------------------
# Spending cap = budget + kill switch.
#
# 1. A budget on this project sends email alerts at var.budget_alert_amounts_usd
#    ($5, $10, $25, $50, $75, $100, $125, $150, $200 of actual spend)
#    and publishes every cost update (several times a day) to a Pub/Sub topic.
# 2. A small Cloud Function reads each update. When cost >= var.kill_switch_usd
#    it detaches the billing account from the project (Google's documented
#    "disable billing with budget notifications" pattern). With no billing
#    account, every paid service in the project stops.
#
# Billing data lags by hours, so the kill threshold sits well below the hard
# limit to leave room for spend that happens before the data catches up.
# The quota caps in quotas.tf are the instant brake; this is the backstop.
# ---------------------------------------------------------------------------

resource "google_pubsub_topic" "budget" {
  name       = "budget-kill-switch"
  depends_on = [google_project_service.apis]
}

# Cloud Billing publishes budget notifications as this Google-managed account.
resource "google_pubsub_topic_iam_member" "billing_publisher" {
  topic  = google_pubsub_topic.budget.id
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:billing-budget-alert@system.gserviceaccount.com"
}

# Extra email recipients for the threshold alerts (Cloud Monitoring channels;
# a budget accepts at most 5).
resource "google_monitoring_notification_channel" "budget_email" {
  for_each     = toset(var.alert_emails)
  display_name = "Budget alert ${each.value}"
  type         = "email"
  labels       = { email_address = each.value }
  depends_on   = [google_project_service.apis]
}

resource "google_billing_budget" "cap" {
  billing_account = var.billing_account_id
  display_name    = "AI Edge Project 2 - hard cap"

  budget_filter {
    projects               = ["projects/${data.google_project.this.number}"]
    credit_types_treatment = var.budget_counts_credits ? "INCLUDE_ALL_CREDITS" : "EXCLUDE_ALL_CREDITS"

    # One window for the whole course instead of a monthly reset, so the cap
    # is cumulative.
    custom_period {
      start_date {
        year  = var.budget_start.year
        month = var.budget_start.month
        day   = var.budget_start.day
      }
      end_date {
        year  = var.budget_end.year
        month = var.budget_end.month
        day   = var.budget_end.day
      }
    }
  }

  amount {
    specified_amount {
      currency_code = "USD"
      units         = tostring(var.budget_total_usd)
    }
  }

  dynamic "threshold_rules" {
    for_each = var.budget_alert_amounts_usd
    content {
      threshold_percent = threshold_rules.value / var.budget_total_usd
      spend_basis       = "CURRENT_SPEND"
    }
  }

  all_updates_rule {
    pubsub_topic   = google_pubsub_topic.budget.id
    schema_version = "1.0"
    monitoring_notification_channels = [
      for c in google_monitoring_notification_channel.budget_email : c.id
    ]
    # Keep the default emails to billing admins (you).
    disable_default_iam_recipients = false
  }

  depends_on = [google_pubsub_topic_iam_member.billing_publisher]
}

# --- Kill-switch function ---------------------------------------------------

resource "google_service_account" "kill_switch" {
  account_id   = "budget-kill-switch"
  display_name = "Detaches billing when the budget cap is hit"
  depends_on   = [google_project_service.apis]
}

# Least privilege for unlinking billing from THIS project only
# (resourcemanager.projects.deleteBillingAssignment). It has no rights on the
# billing account and cannot link billing to anything.
resource "google_project_iam_member" "kill_switch_billing" {
  project = var.project_id
  role    = "roles/billing.projectManager"
  member  = "serviceAccount:${google_service_account.kill_switch.email}"
}

# The Pub/Sub trigger delivers events by invoking the function as this account.
resource "google_project_iam_member" "kill_switch_event_receiver" {
  project = var.project_id
  role    = "roles/eventarc.eventReceiver"
  member  = "serviceAccount:${google_service_account.kill_switch.email}"
}

# Eventarc checks that the trigger's service account may use this project
# (serviceusage.services.use) before it creates the Pub/Sub trigger. Without
# this the function create fails with a 403. The role only lets it call APIs
# that are already enabled; it cannot enable APIs.
resource "google_project_iam_member" "kill_switch_service_usage" {
  project = var.project_id
  role    = "roles/serviceusage.serviceUsageConsumer"
  member  = "serviceAccount:${google_service_account.kill_switch.email}"
}

# Builds the function's container (Cloud Build), instead of the broad default
# compute account.
resource "google_service_account" "function_builder" {
  account_id   = "function-builder"
  display_name = "Builds the kill-switch function"
  depends_on   = [google_project_service.apis]
}

resource "google_project_iam_member" "function_builder" {
  project = var.project_id
  role    = "roles/cloudbuild.builds.builder"
  member  = "serviceAccount:${google_service_account.function_builder.email}"
}

resource "google_storage_bucket" "function_source" {
  name                        = "${var.project_id}-function-source"
  location                    = upper(var.region)
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = true
  depends_on                  = [google_project_service.apis]
}

data "archive_file" "kill_switch" {
  type        = "zip"
  source_dir  = "${path.module}/kill_switch"
  output_path = "${path.module}/.build/kill_switch.zip"
}

resource "google_storage_bucket_object" "kill_switch" {
  # Content hash in the name makes Terraform redeploy when the code changes.
  name   = "kill_switch-${data.archive_file.kill_switch.output_md5}.zip"
  bucket = google_storage_bucket.function_source.name
  source = data.archive_file.kill_switch.output_path
}

resource "google_cloudfunctions2_function" "kill_switch" {
  name     = "budget-kill-switch"
  location = var.region

  build_config {
    runtime         = "python312"
    entry_point     = "stop_billing"
    service_account = google_service_account.function_builder.id
    source {
      storage_source {
        bucket = google_storage_bucket.function_source.name
        object = google_storage_bucket_object.kill_switch.name
      }
    }
  }

  service_config {
    available_memory      = "256M"
    max_instance_count    = 1
    min_instance_count    = 0
    timeout_seconds       = 60
    ingress_settings      = "ALLOW_INTERNAL_ONLY"
    service_account_email = google_service_account.kill_switch.email
    environment_variables = {
      TARGET_PROJECT_ID = var.project_id
      KILL_AT_USD       = tostring(var.kill_switch_usd)
      DRY_RUN           = var.kill_switch_dry_run ? "true" : "false"
    }
  }

  event_trigger {
    trigger_region        = var.region
    event_type            = "google.cloud.pubsub.topic.v1.messagePublished"
    pubsub_topic          = google_pubsub_topic.budget.id
    retry_policy          = "RETRY_POLICY_RETRY"
    service_account_email = google_service_account.kill_switch.email
  }

  depends_on = [
    google_project_iam_member.function_builder,
    google_project_iam_member.kill_switch_event_receiver,
    google_project_iam_member.kill_switch_service_usage,
  ]
}

resource "google_cloud_run_service_iam_member" "kill_switch_invoker" {
  location = google_cloudfunctions2_function.kill_switch.location
  service  = google_cloudfunctions2_function.kill_switch.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.kill_switch.email}"
}
