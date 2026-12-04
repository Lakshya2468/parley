export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ToolDef = { name: string; description: string; parameters: Record<string, any> };
export type ToolCall = { id: string; name: string; args: Record<string, any> };
export type RunOpts = {
  system: string; messages: ChatMessage[]; tools?: ToolDef[]; effort?: string; model?: string;
  onText?: (d: string) => void; execute?: (call: ToolCall) => Promise<unknown>; maxSteps?: number;
};
export type RunResult = { text: string; model: string };
