import JobStatsContainer from "@/components/job-stats/JobStatsContainer";
import packageJson from "../../../../package.json";

export default function JobStatsPage() {
  return (
    <div className="col-span-3 flex flex-col gap-5">
      <JobStatsContainer />
      <p className="text-xs text-muted-foreground">
        {`JobSync v${packageJson.version}`}
      </p>
    </div>
  );
}
