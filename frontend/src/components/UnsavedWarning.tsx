// Warns before a page with unsaved text is left or reloaded (design 8.6,
// "Unsaved text when the key stops working"). The browser asks on a
// reload, a closed tab or another site; a dialog asks when a link inside
// the application is followed. The text itself is kept nowhere but the
// page.
import { useEffect } from "react";
import { useBlocker } from "react-router";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

export function UnsavedWarning({ when }: { when: boolean }) {
  useEffect(() => {
    if (!when) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // What older browsers need to ask.
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [when]);

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      when && currentLocation.pathname !== nextLocation.pathname,
  );
  const blocked = blocker.state === "blocked";

  return (
    <Dialog
      open={blocked}
      onOpenChange={(open) => {
        if (!open && blocked) blocker.reset();
      }}
      width={520}
      title="Leave this page?"
      description="The text you changed is not saved. It is lost if you leave."
      foot={
        <>
          <Button variant="quiet" onClick={() => blocked && blocker.reset()}>
            Stay on the page
          </Button>
          <Button variant="danger" onClick={() => blocked && blocker.proceed()}>
            Leave without saving
          </Button>
        </>
      }
    />
  );
}
