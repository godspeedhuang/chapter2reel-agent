"use client";

import { CopilotKitProvider, CopilotSidebar } from "@copilotkit/react-core/v2";
import { AgentTools } from "@/components/AgentTools";
import { CostMeter } from "@/components/CostMeter";
import { Workspace } from "@/components/Workspace";

export default function Page() {
  return (
    <CopilotKitProvider runtimeUrl="/api/copilotkit">
      <AgentTools />
      <Workspace />
      <CopilotSidebar defaultOpen input={{ disclaimer: CostMeter, showDisclaimer: true }} />
    </CopilotKitProvider>
  );
}
