import { chatHistory } from "@/app/actions";
import { aiProvider } from "@/lib/ai";
import { currentWorkspace } from "@/lib/workspace";
import { Chat } from "@/components/chat";
import { PageHeader } from "@/components/ui";

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const [{ q }, history, w] = await Promise.all([searchParams, chatHistory(), currentWorkspace()]);
  return (
    <>
      <PageHeader title="Assistant" subtitle={`Ask questions, find leads, update deals and rewrite messages for ${w.name}.`} />
      <Chat
        initial={history.map((m) => ({ id: m.id, role: m.role as "user" | "assistant", content: m.content, actions: m.actions ?? [] }))}
        autoAsk={q}
        configured={!!aiProvider()}
      />
    </>
  );
}
