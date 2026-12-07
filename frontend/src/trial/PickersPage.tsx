// Trial page (design 8.6): a combobox over an API list inside a dialog,
// and a menu. Kept as the check to run when a package is upgraded.
import { useState } from "react";
import { findTechniques, type Technique } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Menu } from "../components/Menu";
import { Page, PageTitle } from "../components/Page";
import { Picker } from "../components/Picker";
import styles from "./trial.module.css";

export function PickersPage() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Technique | null>(null);
  const [filter, setFilter] = useState<Technique | null>(null);
  const [action, setAction] = useState<string | null>(null);

  return (
    <Page>
      <PageTitle>Pickers</PageTitle>
      <p data-testid="filter" className={styles.line}>
        {filter ? `Filtering by ${filter.attack_id} ${filter.name}` : "No technique filter."}
      </p>
      <div className={styles.toolbar}>
        <Button
          onClick={() => {
            setDraft(filter);
            setOpen(true);
          }}
        >
          Filter by technique
        </Button>
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title="Filter by technique"
          foot={
            <>
              <Button variant="quiet" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setFilter(draft);
                  setOpen(false);
                }}
              >
                Apply
              </Button>
            </>
          }
        >
          <Picker
            label="Technique"
            what="techniques"
            source={(query, signal) => findTechniques(query, signal)}
            value={draft}
            onChange={setDraft}
            itemKey={(item) => item.attack_id}
            itemLabel={(item) => `${item.attack_id} ${item.name}`}
            renderItem={(item) => (
              <>
                <span className={styles.itemId}>{item.attack_id}</span>
                <span>{item.parent ? `${item.parent.name}: ${item.name}` : item.name}</span>
              </>
            )}
            placeholder="T1053 or scheduled task"
            hint="Type an ATT&CK ID or a name."
          />
        </Dialog>

        <Menu
          label="Actions"
          items={[
            ...["Extract again", "Map again", "Open original"].map((name) => ({
              label: name,
              onSelect: () => setAction(name),
            })),
          ]}
        />
      </div>
      <p data-testid="action" className={styles.line}>
        {action ? `Chosen: ${action}` : "No action chosen."}
      </p>
      {/* Tall enough to scroll, so that scroll locking under a dialog shows. */}
      <div className={styles.tall} />
    </Page>
  );
}
