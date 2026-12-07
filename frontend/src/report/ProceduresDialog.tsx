// The procedures of a behavior's techniques (the canvas's ReportDetail,
// `dialog: procedures`): `GET /procedures?technique=` for each technique
// the behavior is mapped to, with the ones linked to it marked.
//
// For an operator each row has "Link" or "Unlink" (`PATCH
// /behaviors/{id}` with `add_procedures` or `remove_procedures`), saved
// as it is pressed, and the form under the list makes a new procedure
// for one of the behavior's techniques (`POST /procedures`) and links it.
import { useState, type FormEvent } from "react";
import { createProcedure, listProcedures, updateBehavior, type Procedure } from "../api/client";
import { useCan } from "../app/session";
import { Button, buttonClass } from "../components/Button";
import { Dialog, DialogClose } from "../components/Dialog";
import { Field } from "../components/parts";
import { useRead, type Read } from "../follow/useRead";
import { procedureBody, withBehavior } from "./changes";
import { InPlace } from "./InPlace";
import { useReport } from "./ReportShell";
import styles from "./report.module.css";
import { behaviorLabel, procedureMeta, type Behavior } from "./words";
import { fieldsOf, useUnsaved, useWrite, WriteBeside, WriteNotice, Writes } from "./write";

/** How many procedures of one technique are asked for: the service's most. */
const MOST = 200;

function Row({
  behavior,
  procedure,
  linked,
  operator,
}: {
  behavior: Behavior;
  procedure: Procedure;
  linked: boolean;
  operator: boolean;
}) {
  const { amendEvidence, reload } = useReport();
  const write = useWrite(
    linked ? "The procedure was not unlinked." : "The procedure was not linked.",
    procedure.id,
  );

  function toggle() {
    write.run(
      () =>
        updateBehavior(
          behavior.id,
          linked ? { remove_procedures: [procedure.id] } : { add_procedures: [procedure.id] },
        ),
      {
        origin: { from: "control", needs: "operator" },
        done: (answer) => {
          amendEvidence((before) => withBehavior(before, answer));
          reload("evidence");
        },
      },
    );
  }

  return (
    <li className={styles.procedure}>
      <span className={styles.procedureWords}>
        <span className={styles.procedureName}>{procedure.name}</span>
        <span className={styles.procedureMeta}>{procedureMeta(procedure, linked)}</span>
      </span>
      {operator ? (
        <Button
          aria-pressed={linked}
          aria-disabled={write.busy}
          onClick={toggle}
        >
          {linked ? "Unlink" : "Link"}
        </Button>
      ) : null}
      <WriteNotice problem={write.problem} />
      <WriteBeside problem={write.problem} />
    </li>
  );
}

function Rows({
  behavior,
  techniques,
  listed,
  operator,
}: {
  behavior: Behavior;
  techniques: string[];
  listed: Read<Procedure[]>;
  operator: boolean;
}) {
  const linked = new Set(behavior.procedures.map((procedure) => procedure.id));
  return (
    <InPlace read={listed} what="the procedures">
      {(found) => {
        // A procedure linked to the behavior is listed whatever its technique.
        const known = new Set(found.map((procedure) => procedure.id));
        const rows: Procedure[] = [
          ...behavior.procedures.filter((procedure) => !known.has(procedure.id)),
          ...found,
        ];
        return rows.length === 0 ? (
          <p className={styles.noProcedures}>
            {techniques.length === 0
              ? "The behavior is mapped to no technique, so no procedure is listed for it."
              : `No procedure is listed for ${techniques.join(", ")}.`}
          </p>
        ) : (
          <ul className={styles.procedureList}>
            {rows.map((procedure) => (
              <Row
                key={procedure.id}
                behavior={behavior}
                procedure={procedure}
                linked={linked.has(procedure.id)}
                operator={operator}
              />
            ))}
          </ul>
        );
      }}
    </InPlace>
  );
}

/** "New procedure for T1055.003": a name, a platform, "Create and link". */
function NewProcedure({
  behavior,
  techniques,
  listed,
}: {
  behavior: Behavior;
  techniques: string[];
  listed: Read<Procedure[]>;
}) {
  const { amendEvidence, reload } = useReport();
  const [technique, setTechnique] = useState(techniques[0]!);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const write = useWrite("The procedure was not created.", behavior.id);
  useUnsaved("procedure", name.trim() !== "" || platform.trim() !== "");

  function create(event: FormEvent) {
    event.preventDefault();
    write.clear();
    if (name.trim() === "") {
      setRefused("Enter a name.");
      return;
    }
    setRefused(null);
    const body = procedureBody(name, technique, platform);
    write.run(
      async () => {
        const made = await createProcedure(body);
        // It exists now, whatever becomes of the link: the form is
        // emptied so that it is not made twice, and the list read again.
        setName("");
        setPlatform("");
        if (listed.retryAt === null) listed.reload();
        return updateBehavior(behavior.id, { add_procedures: [made.id] });
      },
      {
        origin: { from: "form", fields: ["name", "platform"], needs: "operator" },
        done: (answer) => {
          amendEvidence((before) => withBehavior(before, answer));
          reload("evidence");
        },
      },
    );
  }

  const under = fieldsOf(write.problem);
  return (
    <form className={styles.newProcedure} onSubmit={create} noValidate>
      <WriteNotice problem={write.problem} />
      <h3 className={styles.newProcedureHead}>
        {techniques.length === 1 ? (
          `New procedure for ${technique}`
        ) : (
          <>
            New procedure for
            <select
              aria-label="Technique of the new procedure"
              className={styles.techniqueSelect}
              value={technique}
              onChange={(event) => setTechnique(event.target.value)}
            >
              {techniques.map((one) => (
                <option key={one} value={one}>
                  {one}
                </option>
              ))}
            </select>
          </>
        )}
      </h3>
      <Field label="Name" error={refused ?? under["name"]}>
        {(control) => (
          <input
            {...control}
            type="text"
            maxLength={200}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <div className={styles.short}>
        <Field label="Platform, optional" error={under["platform"]}>
          {(control) => (
            <input
              {...control}
              type="text"
              maxLength={200}
              value={platform}
              onChange={(event) => setPlatform(event.target.value)}
            />
          )}
        </Field>
      </div>
      <Writes>
        <Button type="submit" className={styles.start} aria-disabled={write.busy}>
          Create and link
        </Button>
      </Writes>
      <WriteBeside problem={write.problem} />
    </form>
  );
}

function Body({ behavior }: { behavior: Behavior }) {
  const operator = useCan("operator");
  const techniques = [...new Set(behavior.mappings.map((mapping) => mapping.attack_id))];
  const listed = useRead(
    async (signal) =>
      (await Promise.all(techniques.map((id) => listProcedures(id, MOST, signal)))).flat(),
    [behavior.id, techniques.join(",")],
  );
  // The form stays for a key that may no longer create, with what was typed.
  const [form] = useState(operator);
  return (
    <>
      <Rows behavior={behavior} techniques={techniques} listed={listed} operator={operator} />
      {form && techniques.length > 0 ? (
        <NewProcedure behavior={behavior} techniques={techniques} listed={listed} />
      ) : null}
    </>
  );
}

export function ProceduresDialog({
  behavior,
  open,
  onClose,
}: {
  behavior: Behavior;
  open: boolean;
  onClose: () => void;
}) {
  const operator = useCan("operator");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={600}
      title={`Procedures for behavior ${behaviorLabel(behavior)}`}
      foot={<DialogClose className={buttonClass("primary")}>Done</DialogClose>}
    >
      <p className={styles.description}>
        A procedure is our own name for one specific way of carrying out a technique. It does not
        change when ATT&amp;CK does.{operator ? " Each change is saved as you make it." : null}
      </p>
      {open ? <Body behavior={behavior} /> : null}
    </Dialog>
  );
}
