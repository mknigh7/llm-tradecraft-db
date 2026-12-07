// "Delete this feed?" (the canvas's Feed artboard, `show: delete
// dialog`): says what goes with the feed and asks before
// `DELETE /feeds/{id}`. "Disable instead" is the way to stop reading a
// feed and keep its articles.
// The delete is the page's, not the dialog's: closed and opened again
// while its request is under way, the dialog still shows it as under
// way and sends no second one, and nothing else of it can be chosen.
import { deleteFeed, type Feed } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { WriteBeside, WriteNotice, type Write } from "../write/write";
import styles from "./feed.module.css";
import { deleteHint, deleteLines } from "./words";

function Body({
  feed,
  may,
  write,
  changing,
  onClose,
  onDisable,
  onDeleted,
}: {
  feed: Feed;
  may: boolean;
  /** The page's writer of the delete. */
  write: Write;
  /** Another change of the feed is under way: one more would be dropped. */
  changing: boolean;
  onClose: () => void;
  onDisable: () => void;
  onDeleted: () => void;
}) {
  return (
    <>
      <WriteNotice problem={write.problem} />
      <p className={styles.dialogText}>"{feed.name}" is removed for good. This cannot be undone.</p>
      <ul className={styles.bullets}>
        {deleteLines(feed).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className={styles.hint}>{deleteHint(feed)}</p>
      <div className={styles.dialogFoot}>
        <WriteBeside problem={write.problem} />
        {/* Not while the delete is under way: the feed may be gone already.
            Escape still closes the dialog, and the page says what came of it. */}
        <Button
          aria-disabled={write.busy}
          onClick={() => {
            if (!write.busy) onClose();
          }}
        >
          Keep the feed
        </Button>
        {may && feed.enabled ? (
          <Button
            aria-disabled={write.busy || changing}
            onClick={() => {
              // Not while the feed is being deleted: that cannot be taken
              // back. Nor while another change of it is under way: this
              // one would not be sent.
              if (!write.busy && !changing) onDisable();
            }}
          >
            Disable instead
          </Button>
        ) : null}
        {may ? (
          <Button
            variant="danger"
            aria-disabled={write.busy}
            onClick={() =>
              write.run(() => deleteFeed(feed.id), {
                origin: { from: "control", needs: "operator" },
                // The page decides whether it is still this feed's.
                done: () => onDeleted(),
              })
            }
          >
            Delete feed
          </Button>
        ) : null}
      </div>
    </>
  );
}

export function DeleteDialog({
  open,
  ...body
}: {
  open: boolean;
  feed: Feed;
  may: boolean;
  write: Write;
  changing: boolean;
  onClose: () => void;
  onDisable: () => void;
  onDeleted: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) body.onClose();
      }}
      width={560}
      title="Delete this feed?"
    >
      {open ? <Body {...body} /> : null}
    </Dialog>
  );
}
