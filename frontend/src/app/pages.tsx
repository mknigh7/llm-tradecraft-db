// Which page is built for each address of the route table (routes.ts).
// An address with no entry here shows the placeholder: its name and "not
// built yet". A page that is built has its line here.
import type { ReactElement } from "react";
import { BriefPage } from "../briefs/BriefPage";
import { CampaignPage } from "../campaigns/CampaignPage";
import { CampaignsPage } from "../campaigns/CampaignsPage";
import { ClustersPage } from "../clusters/ClustersPage";
import { Page, PageTitle } from "../components/Page";
import { EntitiesPage } from "../entities/EntitiesPage";
import { AddFeedPage } from "../feeds/AddFeedPage";
import { FeedPage } from "../feeds/FeedPage";
import { FeedsPage } from "../feeds/FeedsPage";
import { AttackPage } from "../attack/AttackPage";
import { AddReportPage } from "../intake/AddReportPage";
import { JobsPage } from "../jobs/JobsPage";
import { ReportPage } from "../report/ReportPage";
import { ReviewFiguresPage } from "../review/ReviewFiguresPage";
import { ReviewQueuePage } from "../review/ReviewQueuePage";
import { ReviewTextPage } from "../review/ReviewTextPage";
import { ReportsPage } from "../reports/ReportsPage";
import { SearchPage } from "../search/SearchPage";
import { EditorPage } from "../trial/EditorPage";
import { ErrorsPage } from "../trial/ErrorsPage";
import { PickersPage } from "../trial/PickersPage";
import type { PageRoute } from "./routes";

const BUILT: Record<string, ReactElement> = {
  reports: <ReportsPage />,
  "reports/new": <AddReportPage />,
  // One component at a report's three addresses: its shell stays from tab to tab.
  "reports/:id": <ReportPage />,
  "reports/:id/text": <ReportPage />,
  "reports/:id/figures": <ReportPage />,
  search: <SearchPage />,
  review: <ReviewQueuePage />,
  "review/:id/text": <ReviewTextPage />,
  "review/:id/figures": <ReviewFiguresPage />,
  campaigns: <CampaignsPage />,
  "campaigns/:id": <CampaignPage />,
  "briefs/:id": <BriefPage />,
  // One component at the list's address and at an entity's: the list
  // stays while its rows are opened. Clusters the same.
  entities: <EntitiesPage />,
  "entities/:kind/:id": <EntitiesPage />,
  clusters: <ClustersPage />,
  "clusters/:id": <ClustersPage />,
  feeds: <FeedsPage />,
  "feeds/new": <AddFeedPage />,
  "feeds/:id": <FeedPage />,
  jobs: <JobsPage />,
  attack: <AttackPage />,
  "_trial/pickers": <PickersPage />,
  "_trial/editor": <EditorPage />,
  "_trial/errors": <ErrorsPage />,
};

function Placeholder({ name }: { name: string }) {
  return (
    <Page>
      <PageTitle lead="This page is not built yet.">{name}</PageTitle>
    </Page>
  );
}

export function pageFor(route: PageRoute): ReactElement {
  return BUILT[route.path] ?? <Placeholder name={route.name} />;
}
