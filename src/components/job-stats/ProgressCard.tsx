import type { JobStatsSummary } from "@/models/jobStats.model";
import { formatNumber } from "./format";

function Figures({ items }: { items: { label: string; value: number }[] }) {
  return (
    <dl className="grid grid-cols-3 gap-3">
      {items.map(({ label, value }) => (
        <div key={label} className="flex flex-col-reverse gap-0.5">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="text-xl font-semibold tabular-nums">
            {formatNumber(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function ProgressCard({
  outcomes,
  review,
}: Pick<JobStatsSummary, "outcomes" | "review">) {
  return (
    <section className="flex flex-col overflow-hidden rounded-lg border">
      <div className="border-b px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">After applying</h2>
      </div>
      <div className="px-5 py-4">
        <Figures
          items={[
            { label: "Interviews", value: outcomes.interviews },
            { label: "Offers", value: outcomes.offers },
            { label: "Rejections", value: outcomes.rejections },
          ]}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-y px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">Your review</h2>
        <span className="text-xs text-muted-foreground">
          {`${formatNumber(review.waitingNow)} waiting in total`}
        </span>
      </div>
      <div className="flex flex-col gap-3 px-5 py-4">
        <Figures
          items={[
            { label: "Waiting", value: review.waiting },
            { label: "Accepted", value: review.accepted },
            { label: "Dismissed", value: review.dismissed },
          ]}
        />
        <p className="text-xs text-muted-foreground">
          Jobs your automations found in this period.
        </p>
      </div>
    </section>
  );
}
