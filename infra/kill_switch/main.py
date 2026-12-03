"""Budget kill switch: detach billing from the project once cost passes a limit.

Triggered by every budget notification on the Pub/Sub topic. Based on
Google's "Disable billing usage with notifications" example.
"""

import base64
import json
import os

import functions_framework
from google.cloud import billing_v1

PROJECT_ID = os.environ["TARGET_PROJECT_ID"]
KILL_AT_USD = float(os.environ["KILL_AT_USD"])
DRY_RUN = os.environ.get("DRY_RUN", "false").lower() == "true"


@functions_framework.cloud_event
def stop_billing(cloud_event):
    data = json.loads(base64.b64decode(cloud_event.data["message"]["data"]).decode("utf-8"))
    cost = float(data.get("costAmount", 0))
    budget = data.get("budgetDisplayName", "?")
    print(f"[{budget}] cost={cost:.2f} {data.get('currencyCode', 'USD')} limit={KILL_AT_USD:.2f}")

    if cost < KILL_AT_USD:
        return

    name = f"projects/{PROJECT_ID}"
    client = billing_v1.CloudBillingClient()
    # Reading billing info needs resourcemanager.projects.get, which the
    # least-privilege role (billing.projectManager) lacks. Like Google's sample,
    # treat "can't tell" as "billing is on" and go ahead.
    try:
        info = client.get_project_billing_info(name=name)
        if not info.billing_enabled:
            print("Billing already disabled.")
            return
        account = info.billing_account_name
    except Exception as e:  # noqa: BLE001
        print(f"Could not read billing info ({type(e).__name__}); assuming billing is enabled.")
        account = "(unknown)"

    if DRY_RUN:
        print(f"DRY_RUN: would detach billing account {account} from {name}")
        return

    client.update_project_billing_info(
        name=name,
        project_billing_info=billing_v1.ProjectBillingInfo(billing_account_name=""),
    )
    print(f"Billing DISABLED for {name} (cost {cost:.2f} >= {KILL_AT_USD:.2f}).")
