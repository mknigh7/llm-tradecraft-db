// A report's page at its three addresses, `reports/{id}`,
// `reports/{id}/text` and `reports/{id}/figures`: the shell the tabs
// share (ReportShell.tsx) around the content of the tab the address
// names. The three addresses are one component, so that the shell, and
// what it has read and follows, stays as it is from tab to tab.
import { useLocation } from "react-router";
import { tabOf } from "./address";
import { EvidenceTab } from "./EvidenceTab";
import { FiguresTab } from "./FiguresTab";
import { ReportShell } from "./ReportShell";
import { TextTab } from "./TextTab";

export function ReportPage() {
  const tab = tabOf(useLocation().pathname);
  return (
    <ReportShell tab={tab}>
      {tab === "evidence" ? (
        <EvidenceTab />
      ) : tab === "text" ? (
        <TextTab />
      ) : (
        <FiguresTab />
      )}
    </ReportShell>
  );
}
