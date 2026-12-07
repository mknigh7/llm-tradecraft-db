"""Builds small Enterprise ATT&CK bundles shaped like the official ones."""

from typing import Any

from llm_tradecraft_db.attack.bundle import ENTERPRISE_COLLECTION_ID

STIX_TYPES = {"T": "attack-pattern", "G": "intrusion-set"}
URL_PATHS = {"attack-pattern": "techniques", "intrusion-set": "groups"}


class BundleBuilder:
    def __init__(self, version: str = "16.1", collection_id: str = ENTERPRISE_COLLECTION_ID):
        self.objects: list[dict[str, Any]] = [
            {
                "type": "x-mitre-collection",
                "id": collection_id,
                "name": "Enterprise ATT&CK",
                "x_mitre_version": version,
                "modified": "2024-11-12T14:00:00.188Z",
            }
        ]
        self._links = 0

    def build(self) -> dict[str, Any]:
        return {"type": "bundle", "id": "bundle--1", "objects": self.objects}

    def _add(self, stix_type: str, attack_id: str, name: str, **fields: Any) -> str:
        stix_id = f"{stix_type}--{attack_id}-{len(self.objects)}"
        path = URL_PATHS.get(stix_type, "software")
        self.objects.append(
            {
                "type": stix_type,
                "id": stix_id,
                "name": name,
                "external_references": [
                    {"source_name": "other", "external_id": "ignored"},
                    {
                        "source_name": "mitre-attack",
                        "external_id": attack_id,
                        "url": f"https://attack.mitre.org/{path}/{attack_id.replace('.', '/')}",
                    },
                ],
                **fields,
            }
        )
        return stix_id

    def technique(
        self, attack_id: str, name: str | None = None, *, tactics: tuple[str, ...] = (), **fields
    ) -> str:
        phases = [{"kill_chain_name": "mitre-attack", "phase_name": tactic} for tactic in tactics]
        phases.append({"kill_chain_name": "other-chain", "phase_name": "ignored"})
        return self._add(
            "attack-pattern",
            attack_id,
            name or f"Technique {attack_id}",
            kill_chain_phases=phases,
            x_mitre_is_subtechnique="." in attack_id,
            **fields,
        )

    def group(self, attack_id: str, name: str, aliases: tuple[str, ...] = (), **fields) -> str:
        return self._add("intrusion-set", attack_id, name, aliases=[name, *aliases], **fields)

    def software(
        self, stix_type: str, attack_id: str, name: str, aliases: tuple[str, ...] = (), **fields
    ) -> str:
        return self._add(stix_type, attack_id, name, x_mitre_aliases=[name, *aliases], **fields)

    def link(self, kind: str, source: str, target: str, **fields: Any) -> None:
        self._links += 1
        self.objects.append(
            {
                "type": "relationship",
                "id": f"relationship--{self._links}",
                "relationship_type": kind,
                "source_ref": source,
                "target_ref": target,
                **fields,
            }
        )


def sample_bundle(version: str = "16.1") -> BundleBuilder:
    """A release with each case the loader handles."""
    builder = BundleBuilder(version)
    task = builder.technique(
        "T1053",
        "Scheduled Task/Job",
        tactics=("execution", "persistence"),
        description="Adversaries may abuse task scheduling.",
        x_mitre_platforms=["Windows", "Linux"],
        x_mitre_data_sources=["Process: Process Creation"],
        x_mitre_detection="Monitor scheduled task creation.",
    )
    scheduled = builder.technique("T1053.005", "Scheduled Task", tactics=("persistence",))
    builder.link("subtechnique-of", scheduled, task)
    # A revoked sub-technique keeps no parent link; the ID names the parent.
    old_sub = builder.technique("T1053.004", "Launchd", revoked=True)
    builder.link("revoked-by", old_sub, scheduled)
    old = builder.technique("T1168", "Local Job Scheduling", revoked=True)
    builder.link("revoked-by", old, task)
    builder.link("revoked-by", old, task, x_mitre_deprecated=True)
    builder.technique("T1064", "Scripting", x_mitre_deprecated=True)

    apt29 = builder.group(
        "G0016", "APT29", ("Cozy Bear", "Midnight Blizzard"), description="A threat group."
    )
    unc = builder.group("G0118", "UNC2452", ("Dark Halo",), revoked=True)
    builder.link("revoked-by", unc, apt29)
    builder.group("G0014", "Night Dragon", x_mitre_deprecated=True)
    builder.group("G1003", "Ember Bear", ("UAC-0056",))
    builder.group("G1031", "Saint Bear", ("UAC-0056", "Thrip"))
    builder.group("G0076", "Thrip")

    tool = builder.software("tool", "S0508", "ngrok")
    retired = builder.software("malware", "S0999", "Ngrok", ("ngrok tunnel",), revoked=True)
    builder.link("revoked-by", retired, tool)
    builder.software("malware", "S0154", "Cobalt Strike", ("Beacon",))
    return builder
