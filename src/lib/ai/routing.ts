// Fork: per-operation LLM routing (primary + fallback), set in Settings → AI Provider.
// Client-safe: the settings page reads the labels; the server maps surfaces to operations.
import type { AiOperation } from "@/models/userSettings.model";
import type { AiSurface } from "./numCtx";

export const AI_OPERATIONS: { id: AiOperation; label: string; hint: string }[] = [
  { id: "chat", label: "AI Assistant chat", hint: "The chat panel's replies and tool choices." },
  { id: "job_tools", label: "Job detail: AI Match, cover letter, resume review", hint: "The AI Match and Cover letter buttons on a job, and resume review. They run inside the chat." },
  { id: "analyze", label: "Analyze a discovered job", hint: "Automations → a discovered job → Analyze." },
  { id: "automation_match", label: "Automation runs (scoring jobs)", hint: "Every job an automation scores while it runs." },
];

export const SURFACE_OPERATION: Record<AiSurface, AiOperation> = {
  chat: "chat",
  chat_nested: "job_tools",
  analyze: "analyze",
  automation_match: "automation_match",
};
