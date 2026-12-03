"use client";

import { CopilotChatInput, CopilotChatUserMessage, CopilotKitProvider, CopilotPopup } from "@copilotkit/react-core/v2";
import type { ComponentProps } from "react";
import { AgentTools } from "@/components/AgentTools";
import { CostMeter } from "@/components/CostMeter";
import { SelectionKeys, getAssistant, parseSelection, removeSelection, setAssistant, thumbOf, useAssistant, withSelection } from "@/components/useAssistant";
import { useProject } from "@/components/useProject";
import { Workspace } from "@/components/Workspace";

/** The chat input with the selected workspace items as removable thumbnail chips above it. */
function AssistantInput(props: ComponentProps<typeof CopilotChatInput>) {
  const { selected } = useAssistant();
  const project = useProject()?.project;
  return (
    <div>
      {selected.length > 0 && (
        <div className="pointer-events-auto mx-auto flex max-w-3xl flex-wrap gap-2 px-4 pb-2">
          {selected.map((s) => (
            <div key={`${s.kind}:${s.id}`} className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-1 pr-1.5 text-xs text-[var(--card-foreground)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {thumbOf(project, s) ? <img src={thumbOf(project, s)} alt="" className="h-9 w-9 rounded object-cover" /> : <span className="h-9 w-9 rounded border border-dashed border-[var(--border)]" />}
              <span className="max-w-[10rem] truncate">{s.label}</span>
              <button
                type="button"
                aria-label={`Remove ${s.label}`}
                onClick={() => removeSelection(s)}
                className="rounded px-1 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--card-foreground)] focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <CopilotChatInput
        {...props}
        disclaimer={CostMeter}
        showDisclaimer
        onSubmitMessage={(value) => {
          props.onSubmitMessage?.(withSelection(value, project, getAssistant().selected));
          setAssistant({ selected: [] });
        }}
      />
    </div>
  );
}

/** A sent user message: thumbnails of the attached items, then the text without the selection tags. */
function UserMessageContent({ content, className }: { content: string; className?: string }) {
  const { text, items } = parseSelection(content);
  return (
    <>
      {items.length > 0 && (
        <div className="mb-2 flex flex-wrap justify-end gap-2">
          {items.map((s) => (
            <figure key={`${s.kind}:${s.id}`} className="w-20 text-center text-[0.7rem] text-[var(--muted-foreground)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s.thumb ? <img src={s.thumb} alt={s.label} className="h-20 w-20 rounded-md border border-[var(--border)] object-cover" /> : <div className="h-20 w-20 rounded-md border border-dashed border-[var(--border)]" />}
              <figcaption className="mt-1 truncate">{s.label}</figcaption>
            </figure>
          ))}
        </div>
      )}
      <CopilotChatUserMessage.MessageRenderer content={text} className={className} />
    </>
  );
}

function Assistant() {
  const { open } = useAssistant();
  return (
    <CopilotPopup
      open={open}
      onOpenChange={(o) => setAssistant({ open: o })}
      width={420}
      height={640}
      input={AssistantInput}
      messageView={{ userMessage: { messageRenderer: UserMessageContent } }}
      labels={{ modalHeaderTitle: "Assistant", chatInputPlaceholder: "Ask the assistant", welcomeMessageText: "What should we adapt today?" }}
    />
  );
}

export default function Page() {
  return (
    <CopilotKitProvider runtimeUrl="/api/copilotkit">
      <AgentTools />
      <SelectionKeys />
      <Workspace />
      <Assistant />
    </CopilotKitProvider>
  );
}
