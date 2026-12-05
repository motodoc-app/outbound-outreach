import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";
import { CommandBar } from "@/components/command-bar";
import { Toaster } from "@/components/toast";
import { currentWorkspace, listWorkspaces } from "@/lib/workspace";
import { dueTasks } from "@/lib/queries";

export const metadata: Metadata = { title: "Outbound", description: "Lead generation, outreach and follow-up CRM" };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const workspace = await currentWorkspace();
  const [workspaces, due] = await Promise.all([listWorkspaces(), dueTasks(workspace.id)]);
  return (
    <html lang="en">
      <body>
        <div className="flex min-h-screen">
          <Sidebar workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))} current={workspace.id} dueCount={due.length} />
          <main className="min-w-0 flex-1 px-5 pt-8 pb-24 md:px-10 md:pt-10">
            <div className="mx-auto max-w-[1180px]">{children}</div>
          </main>
        </div>
        <CommandBar />
        <Toaster />
      </body>
    </html>
  );
}
