terraform {
  required_version = ">= 1.6"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 6.0, < 9.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = ">= 2.4"
    }
  }

  # Local state (terraform.tfstate in this folder). It is gitignored.
}

provider "google" {
  project = var.project_id
  region  = var.region

  # Needed for the billing budget API when you authenticate with your own
  # user account (ADC): API calls are billed/quota'd against this project.
  user_project_override = true
  billing_project       = var.project_id
}
