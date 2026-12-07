import { create } from "zustand";
import type { ThreadCost } from "@/lib/api/resources/thread-costs";

interface ChatHeaderState {
  /** The thread's agent — the header links to its page when set. */
  agentId: string | null;
  agentName: string | null;
  agentEmoji: string | null;
  agentColor: string | null;
  modelId: string | null;
  /** Set for trigger-fired threads: the trigger's id, name and firing time. */
  triggerId: string | null;
  triggerName: string | null;
  triggerRunAt: string | null;
  /** The open thread's cost estimate, shown in the model pill. */
  cost: ThreadCost | null;
  setCost: (cost: ThreadCost | null) => void;
  setCurrentChat: (data: {
    agentId?: string | null;
    agentName: string | null;
    agentEmoji: string | null;
    agentColor?: string | null;
    modelId: string | null;
    triggerId?: string | null;
    triggerName?: string | null;
    triggerRunAt?: string | null;
  }) => void;
  clearCurrentChat: () => void;
  /** Beside the chat panel, full height: the artifact panel portals into it. */
  sidePanelEl: HTMLElement | null;
  setSidePanelEl: (el: HTMLElement | null) => void;
  /** The conversation has scrolled under the header: its rails turn to glass. */
  docked: boolean;
  setDocked: (docked: boolean) => void;
  /** Right-hand slot in the header; pages portal into it via ChatHeaderActions. */
  actionsEl: HTMLElement | null;
  setActionsEl: (el: HTMLElement | null) => void;
}

export const useChatHeaderStore = create<ChatHeaderState>((set) => ({
  agentId: null,
  agentName: null,
  agentEmoji: null,
  agentColor: null,
  modelId: null,
  triggerId: null,
  triggerName: null,
  triggerRunAt: null,
  cost: null,
  setCost: (cost) => {
    set({ cost });
  },
  sidePanelEl: null,
  setSidePanelEl: (sidePanelEl) => {
    set({ sidePanelEl });
  },
  docked: false,
  setDocked: (docked) => {
    set({ docked });
  },
  actionsEl: null,
  setActionsEl: (actionsEl) => {
    set({ actionsEl });
  },
  setCurrentChat: (data) => {
    set({
      agentId: null,
      agentColor: null,
      triggerId: null,
      triggerName: null,
      triggerRunAt: null,
      ...data,
    });
  },
  clearCurrentChat: () => {
    set({
      agentId: null,
      agentName: null,
      agentEmoji: null,
      agentColor: null,
      modelId: null,
      triggerId: null,
      triggerName: null,
      triggerRunAt: null,
      cost: null,
    });
  },
}));
