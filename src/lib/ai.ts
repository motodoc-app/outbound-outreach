import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { z } from "zod";

/**
 * One small interface over two providers.
 * Claude (Anthropic) is the default when ANTHROPIC_API_KEY is set; OpenAI is used otherwise.
 */

type Provider = "anthropic" | "openai";
type Effort = "low" | "medium" | "high";

export function aiProvider(): Provider | null {
  const forced = process.env.AI_PROVIDER as Provider | undefined;
  if (forced === "anthropic" || forced === "openai") return forced;
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) return "anthropic";
  if (process.env.OPENAI_API_KEY) return "openai";
  return null;
}

export function aiModel(): string {
  const p = aiProvider();
  if (p === "anthropic") return process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
  if (p === "openai") return process.env.OPENAI_MODEL || "gpt-5.5";
  return "none";
}

export class AINotConfigured extends Error {
  constructor() {
    super("No AI provider configured. Add ANTHROPIC_API_KEY (recommended) or OPENAI_API_KEY to .env");
  }
}

let _anthropic: Anthropic | null = null;
let _openai: OpenAI | null = null;
const anthropic = () => (_anthropic ??= new Anthropic());
const openai = () => (_openai ??= new OpenAI());

// Anthropic: if a request is declined by a safety classifier, the API re-runs it on a fallback model.
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };

/** Ask the model for JSON that matches a Zod schema. */
export async function generateObject<T extends z.ZodType>(opts: {
  schema: T;
  system: string;
  prompt: string;
  effort?: Effort;
}): Promise<z.infer<T>> {
  const p = aiProvider();
  if (!p) throw new AINotConfigured();

  if (p === "anthropic") {
    const res = await anthropic().beta.messages.parse({
      model: aiModel(),
      max_tokens: 16000,
      system: opts.system,
      messages: [{ role: "user", content: opts.prompt }],
      output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(opts.schema) },
      ...FALLBACK,
    });
    if (res.stop_reason === "refusal") throw new Error("The model declined this request.");
    if (res.stop_reason === "max_tokens") throw new Error("The model ran out of output tokens.");
    if (res.parsed_output == null) throw new Error("The model returned no structured output.");
    return res.parsed_output as z.infer<T>;
  }

  const jsonSchema = JSON.stringify(z.toJSONSchema(opts.schema));
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await openai().chat.completions.create({
      model: aiModel(),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${opts.system}\n\nReply with one JSON object only, matching this JSON Schema exactly:\n${jsonSchema}` },
        { role: "user", content: opts.prompt },
      ],
    });
    try {
      return opts.schema.parse(JSON.parse(res.choices[0]?.message?.content ?? "{}"));
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Model output did not match the schema: ${String(lastErr)}`);
}

/**
 * Research the open web (the provider's hosted web search tool) and return the model's
 * findings as text. Used to find decision makers and their LinkedIn profiles.
 */
export async function webResearch(opts: { system: string; prompt: string }): Promise<string> {
  const p = aiProvider();
  if (!p) throw new AINotConfigured();
  if (p === "anthropic") {
    let messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: opts.prompt }];
    for (let i = 0; i < 4; i++) {
      const res = await anthropic().beta.messages.create({
        model: aiModel(),
        max_tokens: 16000,
        system: opts.system,
        messages,
        tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 6 }],
        output_config: { effort: "medium" },
        ...FALLBACK,
      });
      if (res.stop_reason === "pause_turn") {
        messages = [...messages, { role: "assistant", content: res.content }];
        continue;
      }
      if (res.stop_reason === "refusal") throw new Error("The model declined this request.");
      return res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    }
    throw new Error("Web research did not finish.");
  }
  const res = await openai().responses.create({
    model: aiModel(),
    instructions: opts.system,
    input: opts.prompt,
    tools: [{ type: "web_search" }],
  });
  return res.output_text;
}

/* ---------------- Tool-using assistant ---------------- */

export type AgentTool = {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  run: (input: Record<string, unknown>) => Promise<unknown>;
  /** Short human summary of what a call did, shown under the reply. */
  describe?: (input: Record<string, unknown>, output: unknown) => string;
};

export type ChatTurn = { role: "user" | "assistant"; content: string };
export type AgentAction = { tool: string; summary: string };

const MAX_STEPS = 10;
const clip = (s: string, n = 24000) => (s.length > n ? s.slice(0, n) + "\n…(truncated)" : s);

async function execTool(tools: AgentTool[], name: string, input: Record<string, unknown>, actions: AgentAction[]) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { content: `Unknown tool ${name}`, isError: true };
  try {
    const out = await tool.run(input ?? {});
    actions.push({ tool: name, summary: tool.describe?.(input, out) ?? name.replace(/_/g, " ") });
    return { content: clip(JSON.stringify(out ?? { ok: true })), isError: false };
  } catch (e) {
    return { content: `Error: ${e instanceof Error ? e.message : String(e)}`, isError: true };
  }
}

export async function runAgent(opts: {
  system: string;
  history: ChatTurn[];
  tools: AgentTool[];
}): Promise<{ text: string; actions: AgentAction[] }> {
  const p = aiProvider();
  if (!p) throw new AINotConfigured();
  const actions: AgentAction[] = [];

  if (p === "anthropic") {
    const tools: Anthropic.Beta.BetaTool[] = opts.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters as Anthropic.Beta.BetaTool.InputSchema,
    }));
    const messages: Anthropic.Beta.BetaMessageParam[] = opts.history.map((m) => ({ role: m.role, content: m.content }));
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await anthropic().beta.messages.create({
        model: aiModel(),
        max_tokens: 16000,
        system: opts.system,
        tools,
        messages,
        output_config: { effort: "medium" },
        ...FALLBACK,
      });
      // Append the full content (thinking blocks included) unchanged.
      messages.push({ role: "assistant", content: res.content });
      if (res.stop_reason === "refusal") return { text: "I can't help with that one.", actions };
      if (res.stop_reason === "pause_turn") continue;
      const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || uses.length === 0) {
        const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
        return { text: text || "Done.", actions };
      }
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = await Promise.all(
        uses.map(async (u) => {
          const r = await execTool(opts.tools, u.name, u.input as Record<string, unknown>, actions);
          return { type: "tool_result" as const, tool_use_id: u.id, content: r.content, is_error: r.isError };
        }),
      );
      messages.push({ role: "user", content: results });
    }
    return { text: "I stopped after several steps. Ask me to continue if needed.", actions };
  }

  const tools: OpenAI.Chat.ChatCompletionTool[] = opts.tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: opts.system },
    ...opts.history.map((m) => ({ role: m.role, content: m.content }) as OpenAI.Chat.ChatCompletionMessageParam),
  ];
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await openai().chat.completions.create({ model: aiModel(), messages, tools });
    const msg = res.choices[0]?.message;
    if (!msg) break;
    messages.push(msg);
    const calls = (msg.tool_calls ?? []).filter((c) => c.type === "function");
    if (calls.length === 0) return { text: msg.content?.trim() || "Done.", actions };
    for (const c of calls) {
      let input: Record<string, unknown> = {};
      try {
        input = JSON.parse(c.function.arguments || "{}");
      } catch {
        messages.push({ role: "tool", tool_call_id: c.id, content: "Error: arguments were not valid JSON" });
        continue;
      }
      const r = await execTool(opts.tools, c.function.name, input, actions);
      messages.push({ role: "tool", tool_call_id: c.id, content: r.content });
    }
  }
  return { text: "I stopped after several steps. Ask me to continue if needed.", actions };
}
