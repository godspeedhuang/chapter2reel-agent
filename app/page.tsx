"use client";

import { CopilotKitProvider, CopilotPopup } from "@copilotkit/react-core/v2";
import { AgentTools } from "@/components/AgentTools";
import { CostMeter } from "@/components/CostMeter";
import { SelectionContext, setAssistant, useAssistant } from "@/components/useAssistant";
import { Workspace } from "@/components/Workspace";

function Assistant() {
  const { open, selected } = useAssistant();
  return (
    <CopilotPopup
      open={open}
      onOpenChange={(o) => setAssistant({ open: o })}
      width={420}
      height={640}
      input={{ disclaimer: CostMeter, showDisclaimer: true }}
      labels={{
        modalHeaderTitle: selected ? `Editing ${selected.label}` : "Assistant",
        chatInputPlaceholder: selected ? `Describe the change to ${selected.label}` : "Ask the assistant",
        welcomeMessageText: "What should we adapt today?",
      }}
    />
  );
}

export default function Page() {
  return (
    <CopilotKitProvider runtimeUrl="/api/copilotkit">
      <AgentTools />
      <SelectionContext />
      <Workspace />
      <Assistant />
    </CopilotKitProvider>
  );
}
