import { createCampaign } from "@/app/actions";
import { Card, PageHeader } from "@/components/ui";
import { NicheField, SubmitButton } from "@/components/campaign-form";
import { aiProvider } from "@/lib/ai";
import { placesEnabled } from "@/lib/sources/places";
import { currentWorkspace } from "@/lib/workspace";
import Link from "next/link";

export default async function NewCampaign() {
  const w = await currentWorkspace();
  const ai = !!aiProvider();
  return (
    <>
      <PageHeader title="New campaign" subtitle="Pick a niche and a place. Leads are found, verified, researched and drafted automatically." />
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card>
          <form action={createCampaign} className="space-y-5">
            <NicheField />
            <div>
              <label className="label" htmlFor="location">Where</label>
              <input id="location" name="location" required className="input" placeholder="e.g. Helsinki, Finland" />
            </div>
            <div className="grid gap-5 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor="targetCount">Qualified leads wanted</label>
                <input id="targetCount" name="targetCount" type="number" min={1} max={200} defaultValue={25} className="input" />
              </div>
              <div>
                <label className="label" htmlFor="minScore">Minimum lead score</label>
                <input id="minScore" name="minScore" type="number" min={0} max={100} defaultValue={60} className="input" />
              </div>
              <div>
                <label className="label" htmlFor="language">Write messages in</label>
                <select id="language" name="language" className="input" defaultValue="auto">
                  <option value="auto">Their local language</option>
                  {["English", "Finnish", "Swedish", "German", "French", "Spanish", "Dutch", "Norwegian", "Danish", "Estonian", "Arabic", "Portuguese", "Italian"].map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="decisionMakers">Who to reach</label>
              <input id="decisionMakers" name="decisionMakers" className="input" defaultValue="Owner, Founder, Managing Director, CEO" />
            </div>
            <div>
              <label className="label" htmlFor="criteria">Only include businesses that… (optional)</label>
              <textarea id="criteria" name="criteria" rows={2} className="input" placeholder="e.g. independent (not chains), 3+ staff, rating above 4.0, have a website" />
            </div>
            <div className="flex items-center justify-between border-t hairline pt-5">
              <span className="text-[12.5px] text-[var(--color-tertiary)]">Runs in the background. You can leave this page.</span>
              <SubmitButton />
            </div>
          </form>
        </Card>
        <div className="space-y-4">
          <Card title="What happens">
            <ol className="space-y-3 text-[13.5px] text-[var(--color-secondary)]">
              {[
                ["Find", placesEnabled() ? "Google Maps + OpenStreetMap" : "OpenStreetMap (add Google Maps for more)"],
                ["Enrich", "Website, emails, phones, LinkedIn, socials"],
                ["Verify", "Mail servers, mailbox checks, phone numbers"],
                ["Research", ai ? "What they do, fit score, personal hooks" : "Needs an AI key"],
                ["Draft", "Emails, LinkedIn notes, call scripts, follow-ups"],
              ].map(([k, v], i) => (
                <li key={k} className="flex gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--color-accent-soft)] text-[12px] font-semibold text-[var(--color-accent)]">{i + 1}</span>
                  <span><b className="font-medium text-[var(--color-label)]">{k}.</b> {v}</span>
                </li>
              ))}
            </ol>
          </Card>
          {!w.offer && (
            <div className="rounded-[14px] bg-[var(--color-orange-soft)] p-4 text-[13.5px] text-[var(--color-orange)]">
              Tell me what {w.name} sells first, so research and messages are tailored. <Link href="/settings" className="font-medium underline">Open settings</Link>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
