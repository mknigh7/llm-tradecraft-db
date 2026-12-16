# `ltdb` main commands

Guidance that SKILL.md points to for some questions, then the options of the commands a question about tradecraft is answered with. SKILL.md has how to use them. A positional argument in capitals is required; one in brackets can be left out.

## Unattributed evidence

Evidence with `"attributed": false` is older: no behavior in it says
whose it is, and the report was found because it names the actor, perhaps
only once. Then the evidence's `names`, fetched with neither `--kind` nor
`--q` so that none is left out, says where the report names the actor,
under whatever spelling, and those lines say whether the report is
about it. A report with no such name was linked to the actor by an
operator.

## Counting techniques

`ltdb technique-counts` counts the techniques of the reports that its
filters pick, most reported first. `--rollup` counts a sub-technique
under its parent, so a parent's row then includes the reports mapped
only to its sub-techniques.

`search --technique ID` with the same filters lists the reports behind
a row, 50 at most. It also finds the technique's sub-techniques and the
IDs it replaced, so it can list more reports than the row counts.

## Checking a brief

Check each step of a brief against the cited lines of its behaviors, in
this order:

1. **A behavior that no cite of its step names.** A step's `cites` say
   what it quoted from each behavior when it was drafted: report lines,
   or a part of the behavior. A behavior with no cite may not have been
   quoted at all: a very short quote leaves no cite.
2. **The step's `unsourced`.** Code in the step's procedure that no
   behavior of the brief's steps holds.
3. **The step's `elsewhere`.** Code that none of the step's own behaviors
   holds but a behavior of another step does (`behavior_ids`). It
   may have come from that behavior; it is not compared with the other
   step's procedure.

Two flags say how far a step was checked:

- `"elsewhere_checked": false`: the step's code was not looked up in the
  other steps, so its `unsourced` may hold code that another step's
  behavior has. Look there before treating it as unsupported.
- `"checked": false`: the brief is older, drafted before steps were
  checked this way. It has neither list.

## Options of the main commands

### `search`

Find reports by meaning, by words, and by filters. Each hit is a report with the passages that matched (`matched` in `--json`, with a query only): each has a kind, its text, and where it is: `L120-L140` are lines of the report's text, `F3` is a figure. Fetch the report's text or evidence by its ID to read more. A hit lists at most 50 of the report's techniques, in order of ID; `more_techniques` says how many it leaves out. When nothing matches, the answer names each actor, tool, technique, platform, publisher, and tag given that no report matches.

```
ltdb search [QUERY] [--actor ACTOR]... [--tool TOOL]... [--mentions] [--technique TECHNIQUE]... [--platform PLATFORM]... [--tag TAG]... [--publisher PUBLISHER] [--from FROM] [--to TO] [--cluster CLUSTER] [--verified | --no-verified] [--min-quality MIN_QUALITY] [--exact] [--limit LIMIT]
```

- `--actor`, `--tool`, `--mentions`, `--technique`, `--platform`, `--publisher`, `--exact`: as "Search, then fetch" in SKILL.md explains.
- `--tag`: A tag, as `key` or `key=value`. Repeated: all of them.
- `--from`: Published on or after this date, as 2026-03-01; a report with no publication date is dated by when it was added.
- `--to`: Published on or before this date, dated as with `--from`.
- `--cluster`: Only reports of this cluster, by its ID.
- `--verified`: Only reports with a behavior an operator verified (or, with `--no-verified`, without one).
- `--min-quality`: The lowest quality score to return, from 0 to 1. 0 returns everything; left out, low-quality reports are hidden and counted.
- `--limit`: How many items to return.

### `evidence`

What was extracted from a report: behaviors, techniques, technical details, names, and who the report says was attacked. Every item says where in the report it is from. A behavior is a model's reading: read the cited lines before relying on one whose `verified` is false. Its `n` is its number in the report, as in `B17`; its `id` is unique across reports. Its `actors` are who the report says did it and its `tools` what it was done with, by the entity's name, as a model read the report; `--q NAME` gives one actor's or one tool's behaviors. A report that names several actors gives each its own. `attributed: false` says that no model has done this for the report, so no behavior lists any. `targets` are who the report says was attacked, as a model read it: a `sector` or a `region` from fixed lists, or a `country` by its ISO code with its `name`, each with the report's own words (`as_written`), the place that says so, and the `actors` the report says attacked it (none: nobody the report names). A value is there once for each place, so a report on two actors can list a sector twice. No `targets` means the report names no victim, unless `targets_read: false` says that no model has read the report for them. A technical detail has a `kind`, often a `platform`, and the ID of its behavior when it has one. `limitations` is what the model said kept it from finding more, such as a command the report describes without showing, or text the model did not read; `--kind` and `--q` leave it whole. With either, `shown` says how much of each list is given.

```
ltdb evidence REPORT_ID [--kind {command_line,script,file_path,registry_key,lolbin,service_name,scheduled_task,api_call,named_pipe,mutex,other}]... [--q Q]... [--extraction EXTRACTION]
```

- `--kind`: Only the technical details of this kind, without behaviors or names. Repeated: any of them.
- `--q`: Only the items with this text in them, ignoring case: a behavior by its statement, techniques, procedures, actors, or tools, a technical detail by its value, its platform, or its behavior, a name by its text or its entity. Repeated: any of them. With `--kind`: the details of that kind that have the text, in themselves or in their behavior.
- `--extraction`: An older extraction's ID instead of the current one.

### `source`

A report's text, each line starting with its number as `L000123:`. The line numbers are what citations refer to. Use `--lines` to check citations, several in one command.

```
ltdb source REPORT_ID [--lines LINES]
```

- `--lines`: A line, a range, or several of them with commas between, as `120`, `120-140`, or `120-140,200`. A citation can be given as it is written: `L120-L140`.

### `enriched`

The same text with each figure's description and OCR inserted where it appears. The best single thing to read. Figure blocks are between `<<< figure F3 >>>` and `<<< end figure F3 >>>` and have no line numbers.

```
ltdb enriched REPORT_ID [--lines LINES]
```

- `--lines`: as under `source`.

### `techniques`

Find ATT&CK techniques by a part of the ID or the name.

```
ltdb techniques [--q Q] [--version VERSION] [--after AFTER] [--limit LIMIT]
```

- `--q`: Only techniques whose ID, name, or parent's name contains this text, ignoring case.
- `--version`: An imported ATT&CK release instead of the current one.
- `--after`: Only techniques with an ATT&CK ID after this one.
- `--limit`: as under `search`.

### `technique`

Look up an ATT&CK technique: name, tactics, description, sub-techniques.

```
ltdb technique ATTACK_ID [--version VERSION]
```

- `--version`: as under `techniques`.

### `technique-reports`

The reports and behaviors mapped to a technique. Newest report first, fifty reports unless `--limit` says otherwise; each behavior says where in its report it is from.

```
ltdb technique-reports ATTACK_ID [--before BEFORE] [--limit LIMIT]
```

- `--before`: Only items with an ID below this one, to read the next page.
- `--limit`: as under `search`.

### `technique-counts`

Count the techniques of the reports that a search's filters pick, most reported first. The filters are those of `search` and pick the same reports; without any, every searched report is counted. `--from` and `--to` are the dates the reports were published (or added, for a report with no publication date), so `--from` a month ago counts what was reported in the last month. `reports` on a technique is how many of the counted reports have a behavior mapped to it; a report counts once, whatever its length. `activities` counts the reports of one cluster once: few reports are clustered, so several publishers' reports of one intrusion usually count as several. A mapping is a model's: `search --technique ID` with the same filters lists reports mapped to a technique, 50 at most, and their evidence has the behaviors. That search also finds the technique's sub-techniques and the IDs it replaced, so it can list more reports than the number here. Nothing is counted by the victim's sector or country unless reports carry a tag for it (`ltdb tags`).

```
ltdb technique-counts [--actor ACTOR]... [--tool TOOL]... [--mentions] [--technique TECHNIQUE]... [--platform PLATFORM]... [--tag TAG]... [--publisher PUBLISHER] [--from FROM] [--to TO] [--cluster CLUSTER] [--verified | --no-verified] [--min-quality MIN_QUALITY] [--rollup] [--limit LIMIT]
```

- `--min-quality`: The lowest quality score to count, from 0 to 1. 0 counts every report; left out, low-quality reports are not counted.
- `--rollup`: Count a sub-technique as its technique: T1059.001 as T1059.
- `--limit`: How many techniques to return: 20 when left out, at most 200.
- `--actor`, `--tool`, `--mentions`, `--technique`, `--platform`, `--tag`, `--publisher`, `--from`, `--to`, `--cluster`, `--verified`: as under `search`.

### `entities`

List actors, tools, and malware; `--q` also matches aliases.

```
ltdb entities [--kind {actor,tool,malware}] [--source {attack,operator,model}] [--q Q] [--before BEFORE] [--limit LIMIT]
```

- `--kind`: Only this kind.
- `--source`: Only those ATT&CK lists, those an operator made, or those made from a model's answer about a name.
- `--q`: Only those whose name or an alias contains this text, ignoring case.
- `--before`: as under `technique-reports`.
- `--limit`: as under `search`.
